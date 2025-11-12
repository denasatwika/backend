import type { AuthVariables } from '../types/hono'
import { OpenAPIHono } from '@hono/zod-openapi'
import { z } from '@hono/zod-openapi'
import { fileTypeFromBuffer } from 'file-type'

import { db } from '../db/db'
import { requestAttachments } from '../db/schema'
import { uploadToPinata } from '../lib/pinata'
import { RequestAttachmentResponse, mapAttachmentRow } from '../lib/attachment-utils'

const ALLOWED_MIME = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heic-sequence',
  'image/heif',
  'image/heif-sequence',
])

const EXTENSION_MIME_MAP: Record<string, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  jfif: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  heic: 'image/heic',
  heif: 'image/heif',
}

const normalizeMime = (mime?: string | null) => mime?.split(';')[0]?.trim().toLowerCase() ?? null

const lookupAllowedMime = (mime?: string | null) => {
  const normalized = normalizeMime(mime)
  return normalized && ALLOWED_MIME.has(normalized) ? normalized : null
}

const lookupByExtension = (extension?: string | null) => {
  const normalized = extension?.toLowerCase()
  if (!normalized) return null

  const candidate = EXTENSION_MIME_MAP[normalized]
  return candidate && ALLOWED_MIME.has(candidate) ? candidate : null
}

const lookupFromFilename = (filename?: string | null) => {
  const ext = filename?.split('.').pop()
  return lookupByExtension(ext)
}

const getBlobName = (value: Blob) => {
  const candidate = value as { name?: unknown }
  const name = candidate.name
  if (typeof name === 'string' && name.trim().length > 0) {
    return name
  }
  return undefined
}

const resolveMimeType = async (bytes: Uint8Array, declared?: string | null, filename?: string) => {
  const declaredMatch = lookupAllowedMime(declared)
  if (declaredMatch) return declaredMatch

  const extensionMatch = lookupFromFilename(filename)
  if (extensionMatch) return extensionMatch

  if (!bytes.byteLength) {
    return null
  }

  const detected = await fileTypeFromBuffer(bytes)
  if (detected) {
    const signatureMatch = lookupAllowedMime(detected.mime)
    if (signatureMatch) return signatureMatch

    const detectedExtensionMatch = lookupByExtension(detected.ext)
    if (detectedExtensionMatch) return detectedExtensionMatch
  }

  return null
}

const MAX_ATTACHMENT_BYTES = Number(Bun.env.MAX_ATTACHMENT_BYTES ?? 5 * 1024 * 1024)

const UploadFormSchema = z
  .object({
    file: z
      .instanceof(File)
      .openapi({
        type: 'string',
        format: 'binary',
      })
      .describe('Supporting evidence attachment'),
    uploaderId: z.string().uuid(),
  })
  .openapi('UploadAttachmentForm')

export function registerUploadRoutes(app: OpenAPIHono<{ Variables: AuthVariables }>) {
  app.openapi(
    {
      method: 'post',
      path: '/uploads/attachments',
      tags: ['Uploads'],
      request: {
        body: {
          required: true,
          content: {
            'multipart/form-data': {
              schema: UploadFormSchema,
            },
          },
        },
      },
      responses: {
        200: {
          description: 'File pinned to IPFS and available via gateway URL',
          content: { 'application/json': { schema: RequestAttachmentResponse } },
        },
        400: { description: 'Validation error' },
        415: { description: 'Unsupported media type' },
      },
    },
    async (c) => {
      const form = await c.req.formData()
      const fileValue = form.get('file')
      const uploaderIdValue = form.get('uploaderId')

      if (!(fileValue instanceof Blob)) {
        return c.json({ error: 'file is required' }, 400)
      }
      if (typeof uploaderIdValue !== 'string') {
        return c.json({ error: 'uploaderId is required' }, 400)
      }

      const parsed = UploadFormSchema.safeParse({
        file: fileValue,
        uploaderId: uploaderIdValue,
      })
      if (!parsed.success) {
        return c.json({ error: 'Invalid form payload' }, 400)
      }

      const { file, uploaderId } = parsed.data

      const filename = getBlobName(file)
      const fileSize = file.size

      if (!fileSize) {
        return c.json({ error: 'File is empty' }, 400)
      }

      if (fileSize > MAX_ATTACHMENT_BYTES) {
        return c.json({ error: 'File exceeds maximum size' }, 400)
      }

      const buffer = await file.arrayBuffer()
      const bytes = new Uint8Array(buffer)

      const mimeType = await resolveMimeType(bytes, file.type, filename)
      if (!mimeType) {
        return c.json({ error: 'Unsupported file type' }, 415)
      }

      const uploadResult = await uploadToPinata(
        {
          filename: filename ?? 'attachment',
          mimeType,
          content: bytes,
        },
        { directory: 'requests' },
      )

      const [created] = await db
        .insert(requestAttachments)
        .values({
          uploaderId,
          cid: uploadResult.cid,
          url: uploadResult.gatewayUrl,
          name: uploadResult.name,
          mimeType,
          size: fileSize,
        })
        .returning()

      return c.json(mapAttachmentRow(created))
    },
  )
}

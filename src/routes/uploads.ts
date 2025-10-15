import { OpenAPIHono } from '@hono/zod-openapi'
import { z } from '@hono/zod-openapi'

import { uploadToPinata } from '../lib/pinata'

const ALLOWED_MIME = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
])

const MAX_ATTACHMENT_BYTES = Number(Bun.env.MAX_ATTACHMENT_BYTES ?? 5 * 1024 * 1024)

const UploadResponse = z.object({
  cid: z.string(),
  url: z.string().url(),
  name: z.string(),
  size: z.number().int(),
  mimeType: z.string(),
})

export function registerUploadRoutes(app: OpenAPIHono) {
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
              schema: z.object({
                file: z.instanceof(File, { message: 'file is required' }),
              }),
            },
          },
        },
      },
      responses: {
        200: {
          description: 'File pinned to IPFS and available via gateway URL',
          content: { 'application/json': { schema: UploadResponse } },
        },
        400: { description: 'Validation error' },
        415: { description: 'Unsupported media type' },
      },
    },
    async (c) => {
      const form = await c.req.formData()
      const file = form.get('file')
      if (!(file instanceof File)) {
        return c.json({ error: 'file is required' }, 400)
      }

      if (!file.type || !ALLOWED_MIME.has(file.type)) {
        return c.json({ error: 'Unsupported file type' }, 415)
      }

      if (file.size > MAX_ATTACHMENT_BYTES) {
        return c.json({ error: 'File exceeds maximum size' }, 400)
      }

      const { cid, gatewayUrl } = await uploadToPinata(file, { directory: 'requests' })
      return c.json({
        cid,
        url: gatewayUrl,
        name: file.name,
        size: file.size,
        mimeType: file.type,
      })
    },
  )
}

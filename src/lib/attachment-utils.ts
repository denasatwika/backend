import { and, eq, inArray, isNull, not } from 'drizzle-orm'
import type { InferSelectModel } from 'drizzle-orm'
import { z } from '@hono/zod-openapi'

import { db } from '../db/db'
import type { DB } from '../db/db'
import { requestAttachments, requestTypeEnum } from '../db/schema'

export type RequestTypeValue = (typeof requestTypeEnum.enumValues)[number]
export type RequestAttachmentRow = InferSelectModel<typeof requestAttachments>

export const RequestType = z.enum(requestTypeEnum.enumValues)

export const RequestAttachmentResponse = z.object({
  id: z.uuid(),
  uploaderId: z.uuid(),
  cid: z.string(),
  url: z.url(),
  name: z.string(),
  mimeType: z.string(),
  size: z.number().int(),
  requestId: z.uuid().nullable(),
  requestType: RequestType.nullable(),
  linkedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime().nullable(),
  updatedAt: z.iso.datetime().nullable(),
})

export type RequestAttachmentResponseType = z.infer<typeof RequestAttachmentResponse>

export const mapAttachmentRow = (row: RequestAttachmentRow): RequestAttachmentResponseType => ({
  id: row.id,
  uploaderId: row.uploaderId,
  cid: row.cid,
  url: row.url,
  name: row.name,
  mimeType: row.mimeType,
  size: row.size,
  requestId: row.requestId,
  requestType: row.requestType ?? null,
  linkedAt: row.linkedAt ? row.linkedAt.toISOString() : null,
  createdAt: row.createdAt ? row.createdAt.toISOString() : null,
  updatedAt: row.updatedAt ? row.updatedAt.toISOString() : null,
})

const makeAttachmentKey = (requestType: RequestTypeValue, requestId: string) => `${requestType}:${requestId}`

export type AttachmentMap = Map<string, RequestAttachmentRow[]>

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0]
type Executor = DB | Transaction

export async function fetchAttachmentsForRequests(
  db: Executor,
  requestType: RequestTypeValue,
  requestIds: readonly string[],
): Promise<AttachmentMap> {
  const map: AttachmentMap = new Map()
  if (!requestIds.length) return map

  const rows = await db
    .select()
    .from(requestAttachments)
    .where(
      and(
        eq(requestAttachments.requestType, requestType),
        inArray(requestAttachments.requestId, requestIds as string[]),
      ),
    )

  for (const row of rows) {
    if (!row.requestId) continue
    const key = makeAttachmentKey(requestType, row.requestId)
    const bucket = map.get(key)
    if (bucket) {
      bucket.push(row)
    } else {
      map.set(key, [row])
    }
  }

  return map
}

export async function linkAttachments(
  tx: Executor,
  params: {
    requestType: RequestTypeValue
    requestId: string
    attachmentIds: readonly (string | { id?: string | null })[]
    requesterId: string
  },
): Promise<RequestAttachmentRow[]> {
  const normalizeIds = (values: readonly (string | { id?: string | null })[]) => {
    const ids: string[] = []
    for (const value of values) {
      if (typeof value === 'string') {
        ids.push(value)
        continue
      }
      if (value && typeof value === 'object' && value.id && typeof value.id === 'string') {
        ids.push(value.id)
      }
    }
    return ids
  }

  const normalizedIds = normalizeIds(params.attachmentIds)
  if (!normalizedIds.length) return []

  const uniqueIds = Array.from(new Set(normalizedIds))

  const rows = await tx
    .select()
    .from(requestAttachments)
    .where(inArray(requestAttachments.id, uniqueIds))

  if (rows.length !== uniqueIds.length) {
    throw new Error('One or more attachments are missing or unavailable')
  }

  for (const row of rows) {
    if (row.requestId && row.requestId !== params.requestId) {
      throw new Error('Attachment already linked to a different request')
    }
    if (row.requestType && row.requestType !== params.requestType) {
      throw new Error('Attachment already linked to a different request type')
    }
    if (row.uploaderId !== params.requesterId) {
      throw new Error('Attachment uploader mismatch')
    }
  }

  await tx
    .update(requestAttachments)
    .set({
      requestId: params.requestId,
      requestType: params.requestType,
      linkedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(inArray(requestAttachments.id, uniqueIds))

  const updatedRows = await tx
    .select()
    .from(requestAttachments)
    .where(inArray(requestAttachments.id, uniqueIds))

  if (updatedRows.length !== uniqueIds.length) {
    throw new Error('Failed to link all attachments to the request')
  }

  return updatedRows
}

export async function replaceAttachments(
  tx: Executor,
  params: {
    requestType: RequestTypeValue
    requestId: string
    attachmentIds?: readonly string[]
    requesterId: string
  },
): Promise<RequestAttachmentRow[]> {
  const { attachmentIds } = params
  if (!attachmentIds) {
    return tx
      .select()
      .from(requestAttachments)
      .where(
        and(
          eq(requestAttachments.requestType, params.requestType),
          eq(requestAttachments.requestId, params.requestId),
        ),
      )
  }

  const normalizeIds = (values: readonly (string | { id?: string | null })[]) => {
    const ids: string[] = []
    for (const value of values) {
      if (typeof value === 'string') {
        ids.push(value)
        continue
      }
      if (value && typeof value === 'object' && typeof value.id === 'string') {
        ids.push(value.id)
      }
    }
    return ids
  }

  const targetIds = Array.from(new Set(normalizeIds(attachmentIds)))

  const current = await tx
    .select()
    .from(requestAttachments)
    .where(
      and(
        eq(requestAttachments.requestType, params.requestType),
        eq(requestAttachments.requestId, params.requestId),
      ),
    )

  const currentIds = new Set(current.map((row) => row.id))
  const toDetach = current.filter((row) => !targetIds.includes(row.id))
  const toLink = targetIds.filter((id) => !currentIds.has(id))

  if (toDetach.length) {
    await tx
      .update(requestAttachments)
      .set({
        requestId: null,
        requestType: null,
        linkedAt: null,
        updatedAt: new Date(),
      })
      .where(inArray(requestAttachments.id, toDetach.map((row) => row.id)))
  }

  if (toLink.length) {
    await linkAttachments(tx, {
      requestType: params.requestType,
      requestId: params.requestId,
      attachmentIds: toLink,
      requesterId: params.requesterId,
    })
  }

  return tx
    .select()
    .from(requestAttachments)
    .where(
      and(
        eq(requestAttachments.requestType, params.requestType),
        eq(requestAttachments.requestId, params.requestId),
        not(isNull(requestAttachments.requestId)),
      ),
    )
}

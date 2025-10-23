import { randomUUID } from 'node:crypto'

import { eq } from 'drizzle-orm'
import type { InferSelectModel } from 'drizzle-orm'
import { OpenAPIHono } from '@hono/zod-openapi'
import { z } from '@hono/zod-openapi'

import { db } from '../db/db'
import {
  approvals,
  employees,
  employeeLevelEnum,
  overtimeRequests,
  requestStatusEnum,
} from '../db/schema'

type OvertimeRow = InferSelectModel<typeof overtimeRequests>

const RequestStatus = z.enum(requestStatusEnum.enumValues)
const EmployeeLevel = z.enum(employeeLevelEnum.enumValues)

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const ISO_TIME = /^\d{2}:\d{2}$/

const ApprovalsSeed = z
  .array(
    z.object({
      approverId: z.uuid(),
      approverLevel: EmployeeLevel,
      stage: z.number().int().positive(),
      status: RequestStatus.optional().default('PENDING'),
    }),
  )
  .optional()

const AttachmentMeta = z.object({
  attachmentUrl: z.string().url(),
  attachmentCid: z.string().optional(),
  attachmentName: z.string().optional(),
  attachmentMimeType: z.string().optional(),
  attachmentSize: z.number().int().positive().optional(),
})

const OvertimeCreate = z
  .object({
    requesterId: z.uuid(),
    overtimeDate: z.string().regex(ISO_DATE),
    overtimeStartTime: z.string().regex(ISO_TIME),
    overtimeEndTime: z.string().regex(ISO_TIME),
    overtimeHours: z.number().int().positive(),
    overtimeReason: z.string().max(2000),
    notes: z.string().max(2000).optional(),
    approvals: ApprovalsSeed,
  })
  .merge(AttachmentMeta)
  .openapi('OvertimeRequestCreate')

const OvertimeResponse = z
  .object({
    id: z.uuid(),
    requesterId: z.uuid(),
    type: z.literal('OVERTIME'),
    status: RequestStatus,
    overtimeDate: z.string().regex(ISO_DATE),
    overtimeStartTime: z.string().regex(ISO_TIME),
    overtimeEndTime: z.string().regex(ISO_TIME),
    overtimeHours: z.number(),
    overtimeReason: z.string(),
    notes: z.string().nullable(),
    attachmentUrl: z.string().nullable(),
    attachmentCid: z.string().nullable(),
    attachmentName: z.string().nullable(),
    attachmentMimeType: z.string().nullable(),
    attachmentSize: z.number().int().positive().nullable(),
    createdAt: z.iso.datetime().nullable(),
    updatedAt: z.iso.datetime().nullable(),
  })
  .openapi('OvertimeRequest')

type OvertimeResponseType = z.infer<typeof OvertimeResponse>

const toDate = (value: string) => value
const toTime = (value: string) => `${value}:00`

const asDateString = (value: Date | string | null | undefined) => {
  if (!value) return null
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  return value
}

const asDateTimeString = (value: Date | string | null | undefined) => {
  if (!value) return null
  if (value instanceof Date) return value.toISOString()
  return value
}

const asTimeString = (value: string | null | undefined) => {
  if (!value) return null
  return value.slice(0, 5)
}

const mapOvertimeRow = (row: OvertimeRow): OvertimeResponseType => ({
  id: row.id,
  requesterId: row.requesterId,
  type: 'OVERTIME' as const,
  status: row.status,
  overtimeDate: asDateString(row.overtimeDate)!,
  overtimeStartTime: asTimeString(row.overtimeStartTime)!,
  overtimeEndTime: asTimeString(row.overtimeEndTime)!,
  overtimeHours: row.overtimeHours,
  overtimeReason: row.overtimeReason,
  notes: row.notes ?? null,
  attachmentUrl: row.attachmentUrl ?? null,
  attachmentCid: row.attachmentCid ?? null,
  attachmentName: row.attachmentName ?? null,
  attachmentMimeType: row.attachmentMimeType ?? null,
  attachmentSize: row.attachmentSize ?? null,
  createdAt: asDateTimeString(row.createdAt),
  updatedAt: asDateTimeString(row.updatedAt),
})

const fetchOvertimeRequestById = async (id: string) => {
  const [row] = await db.select().from(overtimeRequests).where(eq(overtimeRequests.id, id))
  return row ?? null
}

export function registerOvertimeRequestRoutes(app: OpenAPIHono) {
  // Lists overtime submissions, optionally filtered by status for managers.
  app.openapi(
    {
      method: 'get',
      path: '/overtime-requests',
      tags: ['Overtime Requests'],
      request: {
        query: z.object({ status: RequestStatus.optional() }),
      },
      responses: {
        200: {
          description: 'Overtime requests list',
          content: { 'application/json': { schema: OvertimeResponse.array() } },
        },
      },
    },
    async (c) => {
      const { status } = c.req.valid('query')

      const rows = status
        ? await db.select().from(overtimeRequests).where(eq(overtimeRequests.status, status))
        : await db.select().from(overtimeRequests)

      return c.json(rows.map(mapOvertimeRow))
    },
  )

  // Creates a fresh overtime request and seeds any staged approvals.
  app.openapi(
    {
      method: 'post',
      path: '/overtime-requests',
      tags: ['Overtime Requests'],
      request: {
        body: { required: true, content: { 'application/json': { schema: OvertimeCreate } } },
      },
      responses: {
        201: { description: 'Created', content: { 'application/json': { schema: OvertimeResponse } } },
        404: { description: 'Requester not found' },
      },
    },
    async (c) => {
      const payload = OvertimeCreate.parse(await c.req.json())

      const [requester] = await db
        .select({ id: employees.id })
        .from(employees)
        .where(eq(employees.id, payload.requesterId))
      if (!requester) return c.json({ error: 'Requester not found' }, 404)

      const created = await db.transaction(async (tx) => {
        const [row] = await tx
          .insert(overtimeRequests)
          .values({
            id: randomUUID(),
            requesterId: payload.requesterId,
            status: 'PENDING',
            overtimeDate: toDate(payload.overtimeDate),
            overtimeStartTime: toTime(payload.overtimeStartTime),
            overtimeEndTime: toTime(payload.overtimeEndTime),
            overtimeHours: payload.overtimeHours,
            overtimeReason: payload.overtimeReason,
            notes: payload.notes ?? null,
            attachmentUrl: payload.attachmentUrl ?? null,
            attachmentCid: payload.attachmentCid ?? null,
            attachmentName: payload.attachmentName ?? null,
            attachmentMimeType: payload.attachmentMimeType ?? null,
            attachmentSize: payload.attachmentSize ?? null,
          })
          .returning()

        if (payload.approvals && payload.approvals.length > 0) {
          await tx.insert(approvals).values(
            payload.approvals.map((appr) => ({
              id: randomUUID(),
              requestType: 'OVERTIME' as const,
              requestId: row.id,
              approverId: appr.approverId,
              approverLevel: appr.approverLevel,
              stage: appr.stage,
              status: appr.status ?? 'PENDING',
              comments: null,
              decidedAt: null,
            })),
          )
        }

        return row
      })

      return c.json(mapOvertimeRow(created), 201)
    },
  )

  // Retrieves the full detail for one overtime request.
  app.openapi(
    {
      method: 'get',
      path: '/overtime-requests/{id}',
      tags: ['Overtime Requests'],
      request: { params: z.object({ id: z.string().uuid() }) },
      responses: {
        200: { description: 'Detail', content: { 'application/json': { schema: OvertimeResponse } } },
        404: { description: 'Not found' },
      },
    },
    async (c) => {
      const { id } = c.req.valid('param')
      const row = await fetchOvertimeRequestById(id)
      if (!row) return c.json({ error: 'Overtime request not found' }, 404)
      return c.json(mapOvertimeRow(row))
    },
  )
}

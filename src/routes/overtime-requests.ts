import { randomUUID } from 'node:crypto'

import { and, eq } from 'drizzle-orm'
import type { InferSelectModel, SQL } from 'drizzle-orm'
import { OpenAPIHono } from '@hono/zod-openapi'
import { z } from '@hono/zod-openapi'

import { db } from '../db/db'
import {
  approvals,
  employees,
  employeeLevelEnum,
  overtimeRequests,
  requestStatusEnum,
  requests,
} from '../db/schema'

type RequestRow = InferSelectModel<typeof requests>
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

type JoinedOvertimeRow = {
  request: RequestRow
  overtime: OvertimeRow
}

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

const buildOvertimeQuery = () =>
  db
    .select({
      request: requests,
      overtime: overtimeRequests,
    })
    .from(overtimeRequests)
    .innerJoin(requests, eq(overtimeRequests.requestId, requests.id))

const fetchOvertimeRequestById = async (id: string) => {
  const [row] = await buildOvertimeQuery().where(and(eq(requests.id, id), eq(requests.type, 'OVERTIME')))
  return row ?? null
}

const mapOvertimeRequest = (row: JoinedOvertimeRow) => ({
  id: row.request.id,
  requesterId: row.request.requesterId,
  type: 'OVERTIME' as const,
  status: row.request.status,
  overtimeDate: asDateString(row.overtime.overtimeDate)!,
  overtimeStartTime: asTimeString(row.overtime.overtimeStartTime)!,
  overtimeEndTime: asTimeString(row.overtime.overtimeEndTime)!,
  overtimeHours: row.overtime.overtimeHours,
  overtimeReason: row.overtime.overtimeReason,
  notes: row.request.notes,
  attachmentUrl: row.request.attachmentUrl,
  attachmentCid: row.request.attachmentCid,
  attachmentName: row.request.attachmentName,
  attachmentMimeType: row.request.attachmentMimeType,
  attachmentSize: row.request.attachmentSize,
  createdAt: asDateTimeString(row.request.createdAt),
  updatedAt: asDateTimeString(row.request.updatedAt),
})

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

      const conditions: SQL<unknown>[] = [eq(requests.type, 'OVERTIME')]
      if (status) {
        conditions.push(eq(requests.status, status))
      }

      const predicate = conditions.length > 1 ? and(...conditions) : conditions[0]
      const rows = await buildOvertimeQuery().where(predicate)
      return c.json(rows.map(mapOvertimeRequest))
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
        const [requestRow] = await tx
          .insert(requests)
          .values({
            id: randomUUID(),
            requesterId: payload.requesterId,
            type: 'OVERTIME',
            status: 'PENDING',
            notes: payload.notes ?? null,
            attachmentUrl: payload.attachmentUrl,
            attachmentCid: payload.attachmentCid ?? null,
            attachmentName: payload.attachmentName ?? null,
            attachmentMimeType: payload.attachmentMimeType ?? null,
            attachmentSize: payload.attachmentSize ?? null,
          })
          .returning()

        await tx.insert(overtimeRequests).values({
          requestId: requestRow.id,
          overtimeDate: toDate(payload.overtimeDate),
          overtimeStartTime: toTime(payload.overtimeStartTime),
          overtimeEndTime: toTime(payload.overtimeEndTime),
          overtimeHours: payload.overtimeHours,
          overtimeReason: payload.overtimeReason,
        })

        if (payload.approvals && payload.approvals.length > 0) {
          await tx.insert(approvals).values(
            payload.approvals.map((appr) => ({
              id: randomUUID(),
              requestId: requestRow.id,
              approverId: appr.approverId,
              approverLevel: appr.approverLevel,
              stage: appr.stage,
              status: appr.status ?? 'PENDING',
              comments: null,
              decidedAt: null,
            })),
          )
        }

        return requestRow
      })

      const row = await fetchOvertimeRequestById(created.id)
      if (!row) return c.json({ error: 'Failed to load created request' }, 500)

      return c.json(mapOvertimeRequest(row), 201)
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
      return c.json(mapOvertimeRequest(row))
    },
  )
}

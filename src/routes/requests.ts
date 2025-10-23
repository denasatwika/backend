import { randomUUID } from 'node:crypto'

import { and, eq } from 'drizzle-orm'
import type { InferSelectModel } from 'drizzle-orm'
import { OpenAPIHono } from '@hono/zod-openapi'
import { z } from '@hono/zod-openapi'

import { db } from '../db/db'
import {
  approvals,
  employees,
  employeeLevelEnum,
  leaveRequests,
  leaveTypeEnum,
  overtimeRequests,
  requestStatusEnum,
  requestTypeEnum,
} from '../db/schema'

type OvertimeRequestRow = InferSelectModel<typeof overtimeRequests>
type LeaveRequestRow = InferSelectModel<typeof leaveRequests>
type ApprovalRow = InferSelectModel<typeof approvals>
type RequestRecord =
  | { type: 'OVERTIME'; value: OvertimeRequestRow }
  | { type: 'LEAVE'; value: LeaveRequestRow }

const RequestType = z.enum(requestTypeEnum.enumValues)
const RequestStatus = z.enum(requestStatusEnum.enumValues)
const LeaveType = z.enum(leaveTypeEnum.enumValues)
const EmployeeLevel = z.enum(employeeLevelEnum.enumValues)

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

const RequestResponse = z
  .object({
    id: z.string().uuid(),
    requesterId: z.string().uuid(),
    type: RequestType,
    status: RequestStatus,
    overtimeDate: z.string().regex(ISO_DATE).nullable(),
    overtimeStartTime: z.string().nullable(),
    overtimeEndTime: z.string().nullable(),
    overtimeHours: z.number().nullable(),
    overtimeReason: z.string().nullable(),
    leaveType: LeaveType.nullable(),
    leaveStartDate: z.string().regex(ISO_DATE).nullable(),
    leaveEndDate: z.string().regex(ISO_DATE).nullable(),
    leaveDays: z.number().nullable(),
    leaveReason: z.string().nullable(),
    notes: z.string().nullable(),
    attachmentUrl: z.string().nullable(),
    attachmentCid: z.string().nullable(),
    attachmentName: z.string().nullable(),
    attachmentMimeType: z.string().nullable(),
    attachmentSize: z.number().int().positive().nullable(),
    createdAt: z.string().datetime().nullable(),
    updatedAt: z.string().datetime().nullable(),
  })
  .openapi('Request')

type RequestResponseType = z.infer<typeof RequestResponse>

const ApprovalResponse = z.object({
  id: z.string().uuid(),
  requestId: z.string().uuid(),
  requestType: RequestType,
  approverId: z.string().uuid(),
  approverLevel: EmployeeLevel,
  stage: z.number().int(),
  status: RequestStatus,
  comments: z.string().nullable(),
  decidedAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime().nullable(),
})

const ApprovalsSeed = z
  .array(
    z.object({
      approverId: z.string().uuid(),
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
    type: z.literal('OVERTIME'),
    requesterId: z.string().uuid(),
    overtimeDate: z.string().regex(ISO_DATE),
    overtimeStartTime: z.string().regex(/^\d{2}:\d{2}$/),
    overtimeEndTime: z.string().regex(/^\d{2}:\d{2}$/),
    overtimeHours: z.number().int().positive(),
    overtimeReason: z.string().max(2000),
    notes: z.string().max(2000).optional(),
    approvals: ApprovalsSeed,
  })
  .merge(AttachmentMeta)

const LeaveCreate = z
  .object({
    type: z.literal('LEAVE'),
    requesterId: z.string().uuid(),
    leaveType: LeaveType,
    leaveStartDate: z.string().regex(ISO_DATE),
    leaveEndDate: z.string().regex(ISO_DATE),
    leaveDays: z.number().int().positive(),
    leaveReason: z.string().max(2000),
    notes: z.string().max(2000).optional(),
    approvals: ApprovalsSeed,
  })
  .merge(AttachmentMeta)

const RequestCreate = z.discriminatedUnion('type', [OvertimeCreate, LeaveCreate]).openapi('RequestCreate')

const RequestUpdate = z
  .object({
    status: RequestStatus.optional(),
    notes: z.string().max(2000).optional(),
    attachmentUrl: z.string().url().optional(),
    attachmentCid: z.string().optional(),
    attachmentName: z.string().optional(),
    attachmentMimeType: z.string().optional(),
    attachmentSize: z.number().int().positive().optional(),
  })
  .openapi('RequestUpdate')

const ApprovalCreate = z
  .object({
    approverId: z.string().uuid(),
    approverLevel: EmployeeLevel,
    stage: z.number().int().positive(),
    status: RequestStatus.optional().default('PENDING'),
    comments: z.string().max(2000).optional(),
  })
  .openapi('ApprovalCreate')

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

const mapOvertimeRow = (row: OvertimeRequestRow): RequestResponseType => ({
  id: row.id,
  requesterId: row.requesterId,
  type: 'OVERTIME' as const,
  status: row.status,
  overtimeDate: asDateString(row.overtimeDate),
  overtimeStartTime: asTimeString(row.overtimeStartTime),
  overtimeEndTime: asTimeString(row.overtimeEndTime),
  overtimeHours: row.overtimeHours,
  overtimeReason: row.overtimeReason,
  leaveType: null,
  leaveStartDate: null,
  leaveEndDate: null,
  leaveDays: null,
  leaveReason: null,
  notes: row.notes ?? null,
  attachmentUrl: row.attachmentUrl ?? null,
  attachmentCid: row.attachmentCid ?? null,
  attachmentName: row.attachmentName ?? null,
  attachmentMimeType: row.attachmentMimeType ?? null,
  attachmentSize: row.attachmentSize ?? null,
  createdAt: asDateTimeString(row.createdAt),
  updatedAt: asDateTimeString(row.updatedAt),
})

const mapLeaveRow = (row: LeaveRequestRow): RequestResponseType => ({
  id: row.id,
  requesterId: row.requesterId,
  type: 'LEAVE' as const,
  status: row.status,
  overtimeDate: null,
  overtimeStartTime: null,
  overtimeEndTime: null,
  overtimeHours: null,
  overtimeReason: null,
  leaveType: row.leaveType,
  leaveStartDate: asDateString(row.leaveStartDate),
  leaveEndDate: asDateString(row.leaveEndDate),
  leaveDays: row.leaveDays,
  leaveReason: row.leaveReason,
  notes: row.notes ?? null,
  attachmentUrl: row.attachmentUrl ?? null,
  attachmentCid: row.attachmentCid ?? null,
  attachmentName: row.attachmentName ?? null,
  attachmentMimeType: row.attachmentMimeType ?? null,
  attachmentSize: row.attachmentSize ?? null,
  createdAt: asDateTimeString(row.createdAt),
  updatedAt: asDateTimeString(row.updatedAt),
})

const mapRequestRecord = (record: RequestRecord): RequestResponseType =>
  record.type === 'OVERTIME' ? mapOvertimeRow(record.value) : mapLeaveRow(record.value)

const fetchOvertimeById = async (id: string) => {
  const [row] = await db.select().from(overtimeRequests).where(eq(overtimeRequests.id, id))
  return row ?? null
}

const fetchLeaveById = async (id: string) => {
  const [row] = await db.select().from(leaveRequests).where(eq(leaveRequests.id, id))
  return row ?? null
}

const fetchRequestRecordById = async (id: string): Promise<RequestRecord | null> => {
  const overtime = await fetchOvertimeById(id)
  if (overtime) return { type: 'OVERTIME', value: overtime }

  const leave = await fetchLeaveById(id)
  if (leave) return { type: 'LEAVE', value: leave }

  return null
}

const mapApproval = (row: ApprovalRow) => ({
  id: row.id,
  requestId: row.requestId,
  requestType: row.requestType,
  approverId: row.approverId,
  approverLevel: row.approverLevel,
  stage: row.stage,
  status: row.status,
  comments: row.comments,
  decidedAt: asDateTimeString(row.decidedAt),
  createdAt: asDateTimeString(row.createdAt),
})

export function registerRequestRoutes(app: OpenAPIHono) {
  // Lists all requests with optional type/status filters for dashboards.
  app.openapi(
    {
      method: 'get',
      path: '/requests',
      tags: ['Requests'],
      request: {
        query: z.object({ type: RequestType.optional(), status: RequestStatus.optional() }),
      },
      responses: {
        200: {
          description: 'Requests list',
          content: { 'application/json': { schema: RequestResponse.array() } },
        },
      },
    },
    async (c) => {
      const { type, status } = c.req.valid('query')
      const results: RequestResponseType[] = []

      if (!type || type === 'OVERTIME') {
        const overtimeList = status
          ? await db.select().from(overtimeRequests).where(eq(overtimeRequests.status, status))
          : await db.select().from(overtimeRequests)
        results.push(...overtimeList.map((row) => mapOvertimeRow(row)))
      }

      if (!type || type === 'LEAVE') {
        const leaveList = status
          ? await db.select().from(leaveRequests).where(eq(leaveRequests.status, status))
          : await db.select().from(leaveRequests)
        results.push(...leaveList.map((row) => mapLeaveRow(row)))
      }

      return c.json(results)
    },
  )

  // Creates a new overtime or leave request and seeds optional approval chain.
  app.openapi(
    {
      method: 'post',
      path: '/requests',
      tags: ['Requests'],
      request: {
        body: { required: true, content: { 'application/json': { schema: RequestCreate } } },
      },
      responses: {
        201: { description: 'Created', content: { 'application/json': { schema: RequestResponse } } },
        404: { description: 'Requester not found' },
      },
    },
    async (c) => {
      const payload = RequestCreate.parse(await c.req.json())

      const [requester] = await db
        .select({ id: employees.id })
        .from(employees)
        .where(eq(employees.id, payload.requesterId))
      if (!requester) return c.json({ error: 'Requester not found' }, 404)

      const created = await db.transaction(async (tx) => {
        if (payload.type === 'OVERTIME') {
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

          return { type: 'OVERTIME', value: row } satisfies RequestRecord
        }

        const [row] = await tx
          .insert(leaveRequests)
          .values({
            id: randomUUID(),
            requesterId: payload.requesterId,
            status: 'PENDING',
            leaveType: payload.leaveType,
            leaveStartDate: toDate(payload.leaveStartDate),
            leaveEndDate: toDate(payload.leaveEndDate),
            leaveDays: payload.leaveDays,
            leaveReason: payload.leaveReason,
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
              requestType: 'LEAVE' as const,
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

        return { type: 'LEAVE', value: row } satisfies RequestRecord
      })

      return c.json(mapRequestRecord(created), 201)
    },
  )

  // Loads a single request with its specialized payload fields.
  app.openapi(
    {
      method: 'get',
      path: '/requests/{id}',
      tags: ['Requests'],
      request: { params: z.object({ id: z.string().uuid() }) },
      responses: {
        200: { description: 'Detail', content: { 'application/json': { schema: RequestResponse } } },
        404: { description: 'Not found' },
      },
    },
    async (c) => {
      const { id } = c.req.valid('param')
      const record = await fetchRequestRecordById(id)
      if (!record) return c.json({ error: 'Request not found' }, 404)
      return c.json(mapRequestRecord(record))
    },
  )

  // Updates high-level request metadata such as status or notes.
  app.openapi(
    {
      method: 'patch',
      path: '/requests/{id}',
      tags: ['Requests'],
      request: {
        params: z.object({ id: z.string().uuid() }),
        body: { required: true, content: { 'application/json': { schema: RequestUpdate } } },
      },
      responses: {
        200: { description: 'Updated', content: { 'application/json': { schema: RequestResponse } } },
        400: { description: 'No fields provided' },
        404: { description: 'Not found' },
      },
    },
    async (c) => {
      const { id } = c.req.valid('param')
      const payload = RequestUpdate.parse(await c.req.json())

      const entries = Object.entries(payload).filter(([, value]) => value !== undefined)
      if (!entries.length) return c.json({ error: 'No fields provided' }, 400)

      const updateData = {
        ...Object.fromEntries(entries),
        updatedAt: new Date(),
      }

      const [updatedOvertime] = await db
        .update(overtimeRequests)
        .set(updateData)
        .where(eq(overtimeRequests.id, id))
        .returning()

      if (updatedOvertime) return c.json(mapOvertimeRow(updatedOvertime))

      const [updatedLeave] = await db
        .update(leaveRequests)
        .set(updateData)
        .where(eq(leaveRequests.id, id))
        .returning()

      if (!updatedLeave) return c.json({ error: 'Request not found' }, 404)

      return c.json(mapLeaveRow(updatedLeave))
    },
  )

  // Shows the approval timeline for a given request.
  app.openapi(
    {
      method: 'get',
      path: '/requests/{id}/approvals',
      tags: ['Approvals'],
      request: { params: z.object({ id: z.string().uuid() }) },
      responses: {
        200: {
          description: 'Approval timeline',
          content: { 'application/json': { schema: ApprovalResponse.array() } },
        },
        404: { description: 'Request not found' },
      },
    },
    async (c) => {
      const { id } = c.req.valid('param')
      const record = await fetchRequestRecordById(id)
      if (!record) return c.json({ error: 'Request not found' }, 404)

      const rows = await db
        .select()
        .from(approvals)
        .where(and(eq(approvals.requestType, record.type), eq(approvals.requestId, id)))
        .orderBy(approvals.stage)

      return c.json(rows.map(mapApproval))
    },
  )

  // Appends an approval stage entry to a request.
  app.openapi(
    {
      method: 'post',
      path: '/requests/{id}/approvals',
      tags: ['Approvals'],
      request: {
        params: z.object({ id: z.string().uuid() }),
        body: { required: true, content: { 'application/json': { schema: ApprovalCreate } } },
      },
      responses: {
        201: { description: 'Approval recorded', content: { 'application/json': { schema: ApprovalResponse } } },
        404: { description: 'Request or approver not found' },
      },
    },
    async (c) => {
      const { id } = c.req.valid('param')
      const payload = ApprovalCreate.parse(await c.req.json())

      const record = await fetchRequestRecordById(id)
      if (!record) return c.json({ error: 'Request not found' }, 404)

      const [approver] = await db
        .select({ id: employees.id })
        .from(employees)
        .where(eq(employees.id, payload.approverId))
      if (!approver) return c.json({ error: 'Approver not found' }, 404)

      const [created] = await db
        .insert(approvals)
        .values({
          id: randomUUID(),
          requestType: record.type,
          requestId: id,
          approverId: payload.approverId,
          approverLevel: payload.approverLevel,
          stage: payload.stage,
          status: payload.status ?? 'PENDING',
          comments: payload.comments ?? null,
          decidedAt: null,
        })
        .returning()

      return c.json(mapApproval(created), 201)
    },
  )
}

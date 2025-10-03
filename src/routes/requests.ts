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
  leaveTypeEnum,
  requestStatusEnum,
  requestTypeEnum,
  requests,
} from '../db/schema'

type RequestRow = InferSelectModel<typeof requests>
type ApprovalRow = InferSelectModel<typeof approvals>

const RequestType = z.enum(requestTypeEnum.enumValues)
const RequestStatus = z.enum(requestStatusEnum.enumValues)
const LeaveType = z.enum(leaveTypeEnum.enumValues)
const EmployeeLevel = z.enum(employeeLevelEnum.enumValues)

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

const RequestResponse = z.object({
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
  createdAt: z.string().datetime().nullable(),
  updatedAt: z.string().datetime().nullable(),
})

const ApprovalResponse = z.object({
  id: z.string().uuid(),
  requestId: z.string().uuid(),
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

const OvertimeCreate = z.object({
  type: z.literal('OVERTIME'),
  requesterId: z.string().uuid(),
  overtimeDate: z.string().regex(ISO_DATE),
  overtimeStartTime: z.string().regex(/^\d{2}:\d{2}$/),
  overtimeEndTime: z.string().regex(/^\d{2}:\d{2}$/),
  overtimeHours: z.number().int().positive(),
  overtimeReason: z.string().max(2000),
  notes: z.string().max(2000).optional(),
  attachmentUrl: z.string().url().optional(),
  approvals: ApprovalsSeed,
})

const LeaveCreate = z.object({
  type: z.literal('LEAVE'),
  requesterId: z.string().uuid(),
  leaveType: LeaveType,
  leaveStartDate: z.string().regex(ISO_DATE),
  leaveEndDate: z.string().regex(ISO_DATE),
  leaveDays: z.number().int().positive(),
  leaveReason: z.string().max(2000),
  notes: z.string().max(2000).optional(),
  attachmentUrl: z.string().url().optional(),
  approvals: ApprovalsSeed,
})

const RequestCreate = z.discriminatedUnion('type', [OvertimeCreate, LeaveCreate]).openapi('RequestCreate')

const RequestUpdate = z
  .object({
    status: RequestStatus.optional(),
    notes: z.string().max(2000).optional(),
    attachmentUrl: z.string().url().optional(),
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

const toDate = (value: string) => new Date(`${value}T00:00:00.000Z`)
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

const mapRequest = (row: RequestRow) => ({
  id: row.id,
  requesterId: row.requesterId,
  type: row.type,
  status: row.status,
  overtimeDate: asDateString(row.overtimeDate),
  overtimeStartTime: row.overtimeStartTime ? row.overtimeStartTime.slice(0, 5) : null,
  overtimeEndTime: row.overtimeEndTime ? row.overtimeEndTime.slice(0, 5) : null,
  overtimeHours: row.overtimeHours,
  overtimeReason: row.overtimeReason,
  leaveType: row.leaveType,
  leaveStartDate: asDateString(row.leaveStartDate),
  leaveEndDate: asDateString(row.leaveEndDate),
  leaveDays: row.leaveDays,
  leaveReason: row.leaveReason,
  notes: row.notes,
  attachmentUrl: row.attachmentUrl,
  createdAt: asDateTimeString(row.createdAt),
  updatedAt: asDateTimeString(row.updatedAt),
})

const mapApproval = (row: ApprovalRow) => ({
  id: row.id,
  requestId: row.requestId,
  approverId: row.approverId,
  approverLevel: row.approverLevel,
  stage: row.stage,
  status: row.status,
  comments: row.comments,
  decidedAt: asDateTimeString(row.decidedAt),
  createdAt: asDateTimeString(row.createdAt),
})

export function registerRequestRoutes(app: OpenAPIHono) {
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

      const rows = type && status
        ? await db
            .select()
            .from(requests)
            .where(and(eq(requests.type, type), eq(requests.status, status)))
        : type
        ? await db.select().from(requests).where(eq(requests.type, type))
        : status
        ? await db.select().from(requests).where(eq(requests.status, status))
        : await db.select().from(requests)

      return c.json(rows.map(mapRequest))
    },
  )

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

      const base = {
        id: randomUUID(),
        requesterId: payload.requesterId,
        type: payload.type,
        status: 'PENDING' as const,
        notes: payload.notes ?? null,
        attachmentUrl: payload.attachmentUrl ?? null,
      }

      const record =
        payload.type === 'OVERTIME'
          ? {
              ...base,
              overtimeDate: toDate(payload.overtimeDate).toISOString(),
              overtimeStartTime: toTime(payload.overtimeStartTime),
              overtimeEndTime: toTime(payload.overtimeEndTime),
              overtimeHours: payload.overtimeHours,
              overtimeReason: payload.overtimeReason,
              leaveType: null,
              leaveStartDate: null,
              leaveEndDate: null,
              leaveDays: null,
              leaveReason: null,
            }
          : {
              ...base,
              overtimeDate: null,
              overtimeStartTime: null,
              overtimeEndTime: null,
              overtimeHours: null,
              overtimeReason: null,
              leaveType: payload.leaveType,
              leaveStartDate: toDate(payload.leaveStartDate).toISOString(),
              leaveEndDate: toDate(payload.leaveEndDate).toISOString(),
              leaveDays: payload.leaveDays,
              leaveReason: payload.leaveReason,
            }

      const [created] = await db.insert(requests).values(record).returning()

      if (payload.approvals && payload.approvals.length > 0) {
        await db.insert(approvals).values(
          payload.approvals.map((appr) => ({
            id: randomUUID(),
            requestId: created.id,
            approverId: appr.approverId,
            approverLevel: appr.approverLevel,
            stage: appr.stage,
            status: appr.status ?? 'PENDING',
            comments: null,
            decidedAt: null,
          })),
        )
      }

      return c.json(mapRequest(created), 201)
    },
  )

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
      const [row] = await db.select().from(requests).where(eq(requests.id, id))
      if (!row) return c.json({ error: 'Request not found' }, 404)
      return c.json(mapRequest(row))
    },
  )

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

      const [updated] = await db
        .update(requests)
        .set(Object.fromEntries(entries))
        .where(eq(requests.id, id))
        .returning()

      if (!updated) return c.json({ error: 'Request not found' }, 404)
      return c.json(mapRequest(updated))
    },
  )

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
      const [requestRow] = await db.select().from(requests).where(eq(requests.id, id))
      if (!requestRow) return c.json({ error: 'Request not found' }, 404)

      const rows = await db
        .select()
        .from(approvals)
        .where(eq(approvals.requestId, id))
        .orderBy(approvals.stage)

      return c.json(rows.map(mapApproval))
    },
  )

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

      const [requestRow] = await db.select().from(requests).where(eq(requests.id, id))
      if (!requestRow) return c.json({ error: 'Request not found' }, 404)

      const [approver] = await db
        .select({ id: employees.id })
        .from(employees)
        .where(eq(employees.id, payload.approverId))
      if (!approver) return c.json({ error: 'Approver not found' }, 404)

      const [created] = await db
        .insert(approvals)
        .values({
          id: randomUUID(),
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

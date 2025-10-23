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
  leaveRequests,
  leaveTypeEnum,
  requestStatusEnum,
} from '../db/schema'
import {
  RequestAttachmentResponse,
  fetchAttachmentsForRequests,
  linkAttachments,
  mapAttachmentRow,
  type RequestAttachmentRow,
} from './attachment-utils'

type LeaveRow = InferSelectModel<typeof leaveRequests>

const LeaveType = z.enum(leaveTypeEnum.enumValues)
const RequestStatus = z.enum(requestStatusEnum.enumValues)
const EmployeeLevel = z.enum(employeeLevelEnum.enumValues)

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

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

const AttachmentResponse = RequestAttachmentResponse

const LeaveCreate = z
  .object({
    requesterId: z.uuid(),
    leaveType: LeaveType,
    leaveStartDate: z.string().regex(ISO_DATE),
    leaveEndDate: z.string().regex(ISO_DATE),
    leaveDays: z.number().int().positive(),
    leaveReason: z.string().max(2000),
    notes: z.string().max(2000).optional(),
    attachmentIds: z.array(z.string().uuid()).max(5).optional(),
    approvals: ApprovalsSeed,
  })
  .openapi('LeaveRequestCreate')

const LeaveResponse = z
  .object({
    id: z.uuid(),
    requesterId: z.uuid(),
    type: z.literal('LEAVE'),
    status: RequestStatus,
    leaveType: LeaveType,
    leaveStartDate: z.string().regex(ISO_DATE),
    leaveEndDate: z.string().regex(ISO_DATE),
    leaveDays: z.number(),
    leaveReason: z.string(),
    notes: z.string().nullable(),
    attachments: AttachmentResponse.array(),
    createdAt: z.iso.datetime().nullable(),
    updatedAt: z.iso.datetime().nullable(),
  })
  .openapi('LeaveRequest')

type LeaveResponseType = z.infer<typeof LeaveResponse>

const toDate = (value: string) => value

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

const attachmentKey = (id: string) => `LEAVE:${id}`

const mapLeaveRow = (row: LeaveRow, attachments: RequestAttachmentRow[] = []): LeaveResponseType => ({
  id: row.id,
  requesterId: row.requesterId,
  type: 'LEAVE' as const,
  status: row.status,
  leaveType: row.leaveType,
  leaveStartDate: asDateString(row.leaveStartDate)!,
  leaveEndDate: asDateString(row.leaveEndDate)!,
  leaveDays: row.leaveDays,
  leaveReason: row.leaveReason,
  notes: row.notes ?? null,
  attachments: attachments.map(mapAttachmentRow),
  createdAt: asDateTimeString(row.createdAt),
  updatedAt: asDateTimeString(row.updatedAt),
})

const fetchLeaveRequestById = async (id: string) => {
  const [row] = await db.select().from(leaveRequests).where(eq(leaveRequests.id, id))
  return row ?? null
}

const fetchLeaveRequestByUserId = async (userId: string) => {
  const [row] = await db.select().from(leaveRequests).where(eq(leaveRequests.requesterId, userId))
  return row ?? null
}

export function registerLeaveRequestRoutes(app: OpenAPIHono) {
  // Lists leave requests with filters for type, status, or requester.
  app.openapi(
    {
      method: 'get',
      path: '/leave-requests',
      tags: ['Leave Requests'],
      request: {
        query: z.object({ status: RequestStatus.optional(), leaveType: LeaveType.optional(), requesterId: z.uuid().optional() }),
      },
      responses: {
        200: {
          description: 'Leave requests list',
          content: { 'application/json': { schema: LeaveResponse.array() } },
        },
      },
    },
    async (c) => {
      const { status, leaveType, requesterId } = c.req.valid('query')

      const conditions: SQL<unknown>[] = []
      if (status) conditions.push(eq(leaveRequests.status, status))
      if (leaveType) conditions.push(eq(leaveRequests.leaveType, leaveType))
      if (requesterId) conditions.push(eq(leaveRequests.requesterId, requesterId))

      const rows =
        conditions.length === 0
          ? await db.select().from(leaveRequests)
          : await db.select().from(leaveRequests).where(and(...conditions))
      const attachmentMap = await fetchAttachmentsForRequests(
        db,
        'LEAVE',
        rows.map((row) => row.id),
      )
      return c.json(rows.map((row) => mapLeaveRow(row, attachmentMap.get(attachmentKey(row.id)) ?? [])))
    },
  )

  // Creates a leave request and optional approval flow.
  app.openapi(
    {
      method: 'post',
      path: '/leave-requests',
      tags: ['Leave Requests'],
      request: {
        body: { required: true, content: { 'application/json': { schema: LeaveCreate } } },
      },
      responses: {
        201: { description: 'Created', content: { 'application/json': { schema: LeaveResponse } } },
        404: { description: 'Requester not found' },
      },
    },
    async (c) => {
      const payload = LeaveCreate.parse(await c.req.json())

      const [requester] = await db
        .select({ id: employees.id })
        .from(employees)
        .where(eq(employees.id, payload.requesterId))
      if (!requester) return c.json({ error: 'Requester not found' }, 404)

      try {
        const created = await db.transaction(async (tx) => {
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

          const attachments = await linkAttachments(tx, {
            requestType: 'LEAVE',
            requestId: row.id,
            attachmentIds: payload.attachmentIds ?? [],
            requesterId: payload.requesterId,
          })

          return { row, attachments }
        })

        return c.json(mapLeaveRow(created.row, created.attachments), 201)
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to create leave request'
        return c.json({ error: message }, 400)
      }
    },
  )

  // Fetches a specific leave request by its identifier.
  app.openapi(
    {
      method: 'get',
      path: '/leave-request/{id}',
      tags: ['Leave Requests'],
      request: { params: z.object({ id: z.uuid() }) },
      responses: {
        200: { description: 'Detail', content: { 'application/json': { schema: LeaveResponse } } },
        404: { description: 'Not found' },
      },
    },
    async (c) => {
      const { id } = c.req.valid('param')
      const row = await fetchLeaveRequestById(id)
      if (!row) return c.json({ error: 'Leave request not found' }, 404)
      const attachmentMap = await fetchAttachmentsForRequests(db, 'LEAVE', [row.id])
      const attachments = attachmentMap.get(attachmentKey(row.id)) ?? []
      return c.json(mapLeaveRow(row, attachments))
    },
  )

  // Convenience lookup to get the latest leave request for a requester.
  app.openapi(
    {
      method: 'get',
      path: '/leave-requests/by-user/{userId}',
      tags: ['Leave Requests'],
      request: { params: z.object({ userId: z.uuid() }) },
      responses: {
        200: { description: 'Detail', content: { 'application/json': { schema: LeaveResponse } } },
        404: { description: 'Not found' },
      },
    },
    async (c) => {
      const { userId } = c.req.valid('param')
      const row = await fetchLeaveRequestByUserId(userId)
      if (!row) return c.json({ error: 'This User does not have any Leave Request' }, 404)
      const attachmentMap = await fetchAttachmentsForRequests(db, 'LEAVE', [row.id])
      const attachments = attachmentMap.get(attachmentKey(row.id)) ?? []
      return c.json(mapLeaveRow(row, attachments))
    },
  )
}

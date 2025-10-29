import { randomUUID } from 'node:crypto'

import { and, eq, type SQL } from 'drizzle-orm'
import { OpenAPIHono } from '@hono/zod-openapi'
import { z } from '@hono/zod-openapi'

import { db } from '../db/db'
import { approvals, employeeLevelEnum, leaveRequests, leaveTypeEnum, requestStatusEnum } from '../db/schema'
import { ApprovalError, planApprovals, materializeLeaveApprovals, presentApprovalStatus, approveLeave, rejectLeave } from '../lib/approval'
import { approvalKey, collectRequesterMeta, fetchLeaveRequester, type RequesterMeta } from '../lib/requester'
import {
  RequestAttachmentResponse,
  fetchAttachmentsForRequests,
  linkAttachments,
  mapAttachmentRow,
  type RequestAttachmentRow,
} from './attachment-utils'

type LeaveRow = typeof leaveRequests.$inferSelect
type LeaveApprovalRow = typeof approvals.$inferSelect

const LeaveType = z.enum(leaveTypeEnum.enumValues)
const RequestStatus = z.enum(requestStatusEnum.enumValues)
const EmployeeLevel = z.enum(employeeLevelEnum.enumValues)
const ApprovalPresentationStatus = z.enum(['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'BLOCKED'])

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

const AttachmentResponse = RequestAttachmentResponse

const LeaveApprovalResponse = z.object({
  id: z.string().uuid(),
  leaveRequestId: z.string().uuid(),
  approverId: z.string().uuid(),
  approverLevel: EmployeeLevel,
  stage: z.number().int().positive(),
  status: ApprovalPresentationStatus,
  comments: z.string().nullable(),
  commentsHash: z.string().nullable(),
  signature: z.string().nullable(),
  signatureR: z.string().nullable(),
  signatureS: z.string().nullable(),
  signatureV: z.number().int().nullable(),
  signedAt: z.string().datetime().nullable(),
  decidedAt: z.string().datetime().nullable(),
  requesterId: z.string().uuid().nullable(),
  requesterName: z.string().nullable(),
  requesterDepartment: z.string().nullable(),
})

type LeaveApprovalResponseType = z.infer<typeof LeaveApprovalResponse>

const LeaveCreate = z
  .object({
    requesterId: z.string().uuid(),
    leaveType: LeaveType,
    leaveStartDate: z.string().regex(ISO_DATE),
    leaveEndDate: z.string().regex(ISO_DATE),
    leaveDays: z.number().int().positive(),
    leaveReason: z.string().max(2000),
    notes: z.string().max(2000).optional(),
    attachmentIds: z.array(z.string().uuid()).max(5).optional(),
  })
  .openapi('LeaveRequestCreate')

const LeaveDecisionPayload = z
  .object({
    actorId: z.string().uuid(),
    comments: z.string().max(2000).optional(),
  })
  .openapi('LeaveDecision')

const LeaveResponse = z
  .object({
    id: z.string().uuid(),
    requesterId: z.string().uuid(),
    requesterName: z.string().nullable(),
    requesterDepartment: z.string().nullable(),
    type: z.literal('LEAVE'),
    status: RequestStatus,
    leaveType: LeaveType,
    leaveStartDate: z.string().regex(ISO_DATE),
    leaveEndDate: z.string().regex(ISO_DATE),
    leaveDays: z.number(),
    leaveReason: z.string(),
    notes: z.string().nullable(),
    attachments: AttachmentResponse.array(),
    createdAt: z.string().datetime().nullable(),
    updatedAt: z.string().datetime().nullable(),
    approvals: LeaveApprovalResponse.array(),
  })
  .openapi('LeaveRequest')

type LeaveResponseType = z.infer<typeof LeaveResponse>

const LeaveDecisionResponse = z.object({
  id: z.string().uuid(),
  status: RequestStatus,
  approvals: LeaveApprovalResponse.array(),
})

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

const normalizeApprovalStatus = (
  status: (typeof requestStatusEnum.enumValues)[number],
): LeaveApprovalResponseType['status'] => presentApprovalStatus(status) as LeaveApprovalResponseType['status']

const mapLeaveRow = (
  row: LeaveRow,
  attachments: RequestAttachmentRow[] = [],
  meta?: RequesterMeta | null,
): LeaveResponseType => ({
  id: row.id,
  requesterId: row.requesterId,
  requesterName: meta?.requesterName ?? null,
  requesterDepartment: meta?.requesterDepartment ?? null,
  type: 'LEAVE',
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
  approvals: [],
})

const mapLeaveApproval = (row: LeaveApprovalRow, meta?: RequesterMeta | null): LeaveApprovalResponseType => ({
  id: row.id,
  leaveRequestId: row.requestId,
  approverId: row.approverId,
  approverLevel: row.approverLevel,
  stage: row.stage,
  status: normalizeApprovalStatus(row.status),
  comments: row.comments ?? null,
  commentsHash: row.commentsHash ?? null,
  signature: row.signature ?? null,
  signatureR: row.signatureR ?? null,
  signatureS: row.signatureS ?? null,
  signatureV: row.signatureV ?? null,
  signedAt: asDateTimeString(row.signedAt),
  decidedAt: asDateTimeString(row.decidedAt),
  requesterId: meta?.requesterId ?? null,
  requesterName: meta?.requesterName ?? null,
  requesterDepartment: meta?.requesterDepartment ?? null,
})

const fetchLeaveRequestById = async (id: string) => {
  const [row] = await db.select().from(leaveRequests).where(eq(leaveRequests.id, id))
  return row ?? null
}

const fetchLeaveRequestByUserId = async (userId: string) => {
  const [row] = await db.select().from(leaveRequests).where(eq(leaveRequests.requesterId, userId))
  return row ?? null
}

const fetchLeaveApprovals = async (executor: any, leaveRequestId: string, meta?: RequesterMeta | null) => {
  const requesterMeta = meta ?? (await fetchLeaveRequester(executor, leaveRequestId))
  const rows: LeaveApprovalRow[] = await executor
    .select()
    .from(approvals)
    .where(and(eq(approvals.requestType, 'LEAVE'), eq(approvals.requestId, leaveRequestId)))
    .orderBy(approvals.stage)
  return rows.map((row: LeaveApprovalRow) => mapLeaveApproval(row, requesterMeta))
}

const handleApprovalError = (c: any, error: unknown) => {
  if (error instanceof ApprovalError) {
    return c.json({ error: error.message }, error.status)
  }
  if (error instanceof Error) {
    return c.json({ error: error.message }, 400)
  }
  return c.json({ error: 'Unexpected error' }, 500)
}

export function registerLeaveRequestRoutes(app: OpenAPIHono) {
  // Lists leave requests with filters for type, status, or requester.
  app.openapi(
    {
      method: 'get',
      path: '/leave-requests',
      tags: ['Leave Requests'],
      request: {
        query: z.object({ status: RequestStatus.optional(), leaveType: LeaveType.optional(), requesterId: z.string().uuid().optional() }),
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

      const rows: LeaveRow[] =
        conditions.length === 0
          ? await db.select().from(leaveRequests)
          : await db.select().from(leaveRequests).where(and(...conditions))

      const requesterMeta = await collectRequesterMeta(
        db,
        rows.map((row) => ({ requestType: 'LEAVE', requestId: row.id })),
      )
      const attachmentMap = await fetchAttachmentsForRequests(
        db,
        'LEAVE',
        rows.map((row) => row.id),
      )

      const serializeRow = async (row: LeaveRow) => {
        const attachments = attachmentMap.get(attachmentKey(row.id)) ?? []
        const meta = requesterMeta.get(approvalKey('LEAVE', row.id)) ?? null
        const approvals = await fetchLeaveApprovals(db, row.id, meta)
        return {
          ...mapLeaveRow(row, attachments, meta),
          approvals,
        }
      }

      return c.json(await Promise.all(rows.map((row: LeaveRow) => serializeRow(row))))
    },
  )

  // Creates a leave request and seeds automatic approval chain.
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
        422: { description: 'Approval chain unavailable' },
      },
    },
    async (c) => {
      const payload = LeaveCreate.parse(await c.req.json())

      try {
        const created = await db.transaction(async (tx) => {
          const chain = await planApprovals(tx, { requesterId: payload.requesterId })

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

          await materializeLeaveApprovals(tx, row.id, chain)

          const attachments = await linkAttachments(tx, {
            requestType: 'LEAVE',
            requestId: row.id,
            attachmentIds: payload.attachmentIds ?? [],
            requesterId: payload.requesterId,
          })

          const meta = await fetchLeaveRequester(tx, row.id)
          const approvals = await fetchLeaveApprovals(tx, row.id, meta)

          return { row, approvals, attachments, meta }
        })

        return c.json(
          {
            ...mapLeaveRow(created.row, created.attachments, created.meta),
            approvals: created.approvals,
          },
          201,
        )
      } catch (error) {
        return handleApprovalError(c, error)
      }
    },
  )

  // Approves the current stage for a leave request.
  app.openapi(
    {
      method: 'post',
      path: '/leave-requests/{id}/approve',
      tags: ['Leave Requests'],
      request: {
        params: z.object({ id: z.string().uuid() }),
        body: { required: true, content: { 'application/json': { schema: LeaveDecisionPayload } } },
      },
      responses: {
        200: { description: 'Approved', content: { 'application/json': { schema: LeaveDecisionResponse } } },
        403: { description: 'Forbidden' },
        404: { description: 'Not found' },
        409: { description: 'Stage not pending' },
      },
    },
    async (c) => {
      const { id } = c.req.valid('param')
      const payload = LeaveDecisionPayload.parse(await c.req.json())

      try {
        const result = await db.transaction(async (tx) => {
          await approveLeave(tx, id, payload.actorId, payload.comments)

          const [request] = await tx.select().from(leaveRequests).where(eq(leaveRequests.id, id))
          if (!request) {
            throw new ApprovalError(404, 'Leave request not found')
          }

          const meta = await fetchLeaveRequester(tx, id)
          const approvals = await fetchLeaveApprovals(tx, id, meta)
          return { request, approvals }
        })

        return c.json(
          LeaveDecisionResponse.parse({
            id,
            status: result.request.status,
            approvals: result.approvals,
          }),
        )
      } catch (error) {
        return handleApprovalError(c, error)
      }
    },
  )

  // Rejects the current stage for a leave request.
  app.openapi(
    {
      method: 'post',
      path: '/leave-requests/{id}/reject',
      tags: ['Leave Requests'],
      request: {
        params: z.object({ id: z.string().uuid() }),
        body: { required: true, content: { 'application/json': { schema: LeaveDecisionPayload } } },
      },
      responses: {
        200: { description: 'Rejected', content: { 'application/json': { schema: LeaveDecisionResponse } } },
        403: { description: 'Forbidden' },
        404: { description: 'Not found' },
        409: { description: 'Stage not pending' },
      },
    },
    async (c) => {
      const { id } = c.req.valid('param')
      const payload = LeaveDecisionPayload.parse(await c.req.json())

      try {
        const result = await db.transaction(async (tx) => {
          await rejectLeave(tx, id, payload.actorId, payload.comments)

          const [request] = await tx.select().from(leaveRequests).where(eq(leaveRequests.id, id))
          if (!request) {
            throw new ApprovalError(404, 'Leave request not found')
          }

          const meta = await fetchLeaveRequester(tx, id)
          const approvals = await fetchLeaveApprovals(tx, id, meta)
          return { request, approvals }
        })

        return c.json(
          LeaveDecisionResponse.parse({
            id,
            status: result.request.status,
            approvals: result.approvals,
          }),
        )
      } catch (error) {
        return handleApprovalError(c, error)
      }
    },
  )

  // Fetches a specific leave request with approvals.
  app.openapi(
    {
      method: 'get',
      path: '/leave-requests/{id}',
      tags: ['Leave Requests'],
      request: { params: z.object({ id: z.string().uuid() }) },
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
      const meta = await fetchLeaveRequester(db, row.id)
      const approvals = await fetchLeaveApprovals(db, id, meta)
      return c.json({
        ...mapLeaveRow(row, attachmentMap.get(attachmentKey(row.id)) ?? [], meta),
        approvals,
      })
    },
  )

  // Convenience lookup to get the latest leave request for a requester.
  app.openapi(
    {
      method: 'get',
      path: '/leave-requests/by-user/{userId}',
      tags: ['Leave Requests'],
      request: { params: z.object({ userId: z.string().uuid() }) },
      responses: {
        200: { description: 'Detail', content: { 'application/json': { schema: LeaveResponse } } },
        404: { description: 'Not found' },
      },
    },
    async (c) => {
      const { userId } = c.req.valid('param')
      const row = await fetchLeaveRequestByUserId(userId)
      if (!row) return c.json({ error: 'This user does not have any Leave Request' }, 404)
      const attachmentMap = await fetchAttachmentsForRequests(db, 'LEAVE', [row.id])
      const meta = await fetchLeaveRequester(db, row.id)
      const approvals = await fetchLeaveApprovals(db, row.id, meta)
      return c.json({
        ...mapLeaveRow(row, attachmentMap.get(attachmentKey(row.id)) ?? [], meta),
        approvals,
      })
    },
  )
}

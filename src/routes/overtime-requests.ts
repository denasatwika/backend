import type { AuthVariables } from '../types/hono'
import { randomUUID } from 'node:crypto'

import { and, eq, type SQL } from 'drizzle-orm'
import { OpenAPIHono } from '@hono/zod-openapi'
import { z } from '@hono/zod-openapi'
import type { Context } from 'hono'

import { db, type DB } from '../db/db'
import { approvals, employeeLevelEnum, overtimeRequests, requestStatusEnum } from '../db/schema'
import { ApprovalError, planApprovals, materializeOvertimeApprovals, presentApprovalStatus, approveOvertime, rejectOvertime } from '../lib/approval'
import { approvalKey, collectRequesterMeta, fetchOvertimeRequester, type RequesterMeta } from '../lib/requester'
import {
  RequestAttachmentResponse,
  fetchAttachmentsForRequests,
  linkAttachments,
  mapAttachmentRow,
  type RequestAttachmentRow,
} from '../lib/attachment-utils'

type OvertimeRow = typeof overtimeRequests.$inferSelect
type OvertimeApprovalRow = typeof approvals.$inferSelect

const RequestStatus = z.enum(requestStatusEnum.enumValues)
const EmployeeLevel = z.enum(employeeLevelEnum.enumValues)
const ApprovalPresentationStatus = z.enum(['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'BLOCKED'])

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const ISO_TIME = /^\d{2}:\d{2}$/

const AttachmentResponse = RequestAttachmentResponse

const OvertimeCreate = z
  .object({
    requesterId: z.string().uuid(),
    overtimeDate: z.string().regex(ISO_DATE),
    overtimeStartTime: z.string().regex(ISO_TIME),
    overtimeEndTime: z.string().regex(ISO_TIME),
    overtimeHours: z.number().int().positive(),
    overtimeReason: z.string().max(2000),
    notes: z.string().max(2000).optional(),
    attachmentIds: z.array(z.string().uuid()).max(5).optional(),
  })
  .openapi('OvertimeRequestCreate')

const OvertimeDecisionPayload = z
  .object({
    actorId: z.string().uuid(),
    comments: z.string().max(2000).optional(),
  })
  .openapi('OvertimeDecision')

const OvertimeApprovalResponse = z.object({
  id: z.string().uuid(),
  requestId: z.string().uuid(),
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

type OvertimeApprovalResponseType = z.infer<typeof OvertimeApprovalResponse>

const OvertimeResponse = z
  .object({
    id: z.string().uuid(),
    requesterId: z.string().uuid(),
    requesterName: z.string().nullable(),
    requesterDepartment: z.string().nullable(),
    type: z.literal('OVERTIME'),
    status: RequestStatus,
    overtimeDate: z.string().regex(ISO_DATE),
    overtimeStartTime: z.string().regex(ISO_TIME),
    overtimeEndTime: z.string().regex(ISO_TIME),
    overtimeHours: z.number(),
    overtimeReason: z.string(),
    notes: z.string().nullable(),
    attachments: AttachmentResponse.array(),
    createdAt: z.string().datetime().nullable(),
    updatedAt: z.string().datetime().nullable(),
    approvals: OvertimeApprovalResponse.array(),
  })
  .openapi('OvertimeRequest')

type OvertimeResponseType = z.infer<typeof OvertimeResponse>

const OvertimeDecisionResponse = z.object({
  id: z.string().uuid(),
  status: RequestStatus,
  approvals: OvertimeApprovalResponse.array(),
})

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

const attachmentKey = (id: string) => `OVERTIME:${id}`

const normalizeApprovalStatus = (
  status: (typeof requestStatusEnum.enumValues)[number],
): OvertimeApprovalResponseType['status'] => presentApprovalStatus(status) as OvertimeApprovalResponseType['status']

const mapOvertimeRow = (
  row: OvertimeRow,
  attachments: RequestAttachmentRow[] = [],
  meta?: RequesterMeta | null,
): OvertimeResponseType => ({
  id: row.id,
  requesterId: row.requesterId,
  requesterName: meta?.requesterName ?? null,
  requesterDepartment: meta?.requesterDepartment ?? null,
  type: 'OVERTIME',
  status: row.status,
  overtimeDate: asDateString(row.overtimeDate)!,
  overtimeStartTime: asTimeString(row.overtimeStartTime)!,
  overtimeEndTime: asTimeString(row.overtimeEndTime)!,
  overtimeHours: row.overtimeHours,
  overtimeReason: row.overtimeReason,
  notes: row.notes ?? null,
  attachments: attachments.map(mapAttachmentRow),
  createdAt: asDateTimeString(row.createdAt),
  updatedAt: asDateTimeString(row.updatedAt),
  approvals: [],
})

const mapOvertimeApproval = (
  row: OvertimeApprovalRow,
  meta?: RequesterMeta | null,
): OvertimeApprovalResponseType => ({
  id: row.id,
  requestId: row.requestId,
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

const fetchOvertimeRequestById = async (id: string) => {
  const [row] = await db.select().from(overtimeRequests).where(eq(overtimeRequests.id, id))
  return row ?? null
}

const fetchOvertimeApprovals = async (executor: DB, overtimeRequestId: string, meta?: RequesterMeta | null) => {
  const requesterMeta = meta ?? (await fetchOvertimeRequester(executor, overtimeRequestId))
  const rows: OvertimeApprovalRow[] = await executor
    .select()
    .from(approvals)
    .where(and(eq(approvals.requestId, overtimeRequestId), eq(approvals.requestType, 'OVERTIME')))
    .orderBy(approvals.stage)
  return rows.map((row: OvertimeApprovalRow) => mapOvertimeApproval(row, requesterMeta))
}

const handleApprovalError = (c: Context, error: unknown) => {
  if (error instanceof ApprovalError) {
    return c.json({ error: error.message }, error.status)
  }
  if (error instanceof Error) {
    return c.json({ error: error.message }, 400)
  }
  return c.json({ error: 'Unexpected error' }, 500)
}

export function registerOvertimeRequestRoutes(app: OpenAPIHono<{ Variables: AuthVariables }>) {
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

      const rows: OvertimeRow[] = status
        ? await db.select().from(overtimeRequests).where(eq(overtimeRequests.status, status))
        : await db.select().from(overtimeRequests)

      const requesterMeta = await collectRequesterMeta(
        db,
        rows.map((row) => ({ requestType: 'OVERTIME', requestId: row.id })),
      )
      const attachmentMap = await fetchAttachmentsForRequests(
        db,
        'OVERTIME',
        rows.map((row) => row.id),
      )

      const serializeRow = async (row: OvertimeRow) => {
        const attachments = attachmentMap.get(attachmentKey(row.id)) ?? []
        const meta = requesterMeta.get(approvalKey('OVERTIME', row.id)) ?? null
        const approvals = await fetchOvertimeApprovals(db, row.id, meta)
        return {
          ...mapOvertimeRow(row, attachments, meta),
          approvals,
        }
      }

      return c.json(await Promise.all(rows.map((row: OvertimeRow) => serializeRow(row))))
    },
  )

  // Creates a fresh overtime request and materialises the approval chain.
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
        422: { description: 'Approval chain unavailable' },
      },
    },
    async (c) => {
      const payload = OvertimeCreate.parse(await c.req.json())

      try {
        const created = await db.transaction(async (tx) => {
          const chain = await planApprovals(tx, { requesterId: payload.requesterId })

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
            })
            .returning()

          await materializeOvertimeApprovals(tx, row.id, chain)

          const attachments = await linkAttachments(tx, {
            requestType: 'OVERTIME',
            requestId: row.id,
            attachmentIds: payload.attachmentIds ?? [],
            requesterId: payload.requesterId,
          })

          const meta = await fetchOvertimeRequester(tx, row.id)
          const approvalsRows = await fetchOvertimeApprovals(tx, row.id, meta)

          return { row, attachments, approvals: approvalsRows, meta }
        })

        return c.json(
          {
            ...mapOvertimeRow(created.row, created.attachments, created.meta),
            approvals: created.approvals,
          },
          201,
        )
      } catch (error) {
        return handleApprovalError(c, error)
      }
    },
  )

  // Records an approver decision for an overtime request.
  app.openapi(
    {
      method: 'post',
      path: '/overtime-requests/{id}/approve',
      tags: ['Overtime Requests'],
      request: {
        params: z.object({ id: z.string().uuid() }),
        body: { required: true, content: { 'application/json': { schema: OvertimeDecisionPayload } } },
      },
      responses: {
        200: { description: 'Approved', content: { 'application/json': { schema: OvertimeDecisionResponse } } },
        403: { description: 'Forbidden' },
        404: { description: 'Not found' },
        409: { description: 'Stage not pending' },
      },
    },
    async (c) => {
      const { id } = c.req.valid('param')
      const payload = OvertimeDecisionPayload.parse(await c.req.json())

      try {
        const result = await db.transaction(async (tx) => {
          await approveOvertime(tx, id, payload.actorId, payload.comments)

          const [request] = await tx.select().from(overtimeRequests).where(eq(overtimeRequests.id, id))
          if (!request) {
            throw new ApprovalError(404, 'Overtime request not found')
          }

          const meta = await fetchOvertimeRequester(tx, id)
          const approvalsRows = await fetchOvertimeApprovals(tx, id, meta)
          return { request, approvals: approvalsRows }
        })

        return c.json(
          OvertimeDecisionResponse.parse({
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

  app.openapi(
    {
      method: 'post',
      path: '/overtime-requests/{id}/reject',
      tags: ['Overtime Requests'],
      request: {
        params: z.object({ id: z.string().uuid() }),
        body: { required: true, content: { 'application/json': { schema: OvertimeDecisionPayload } } },
      },
      responses: {
        200: { description: 'Rejected', content: { 'application/json': { schema: OvertimeDecisionResponse } } },
        403: { description: 'Forbidden' },
        404: { description: 'Not found' },
        409: { description: 'Stage not pending' },
      },
    },
    async (c) => {
      const { id } = c.req.valid('param')
      const payload = OvertimeDecisionPayload.parse(await c.req.json())

      try {
        const result = await db.transaction(async (tx) => {
          await rejectOvertime(tx, id, payload.actorId, payload.comments)

          const [request] = await tx.select().from(overtimeRequests).where(eq(overtimeRequests.id, id))
          if (!request) {
            throw new ApprovalError(404, 'Overtime request not found')
          }

          const meta = await fetchOvertimeRequester(tx, id)
          const approvalsRows = await fetchOvertimeApprovals(tx, id, meta)
          return { request, approvals: approvalsRows }
        })

        return c.json(
          OvertimeDecisionResponse.parse({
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
      const attachmentMap = await fetchAttachmentsForRequests(db, 'OVERTIME', [row.id])
      const meta = await fetchOvertimeRequester(db, row.id)
      const approvalsRows = await fetchOvertimeApprovals(db, id, meta)
      return c.json({
        ...mapOvertimeRow(row, attachmentMap.get(attachmentKey(row.id)) ?? [], meta),
        approvals: approvalsRows,
      })
    },
  )
}

import { OpenAPIHono } from '@hono/zod-openapi'
import { z } from '@hono/zod-openapi'
import { and, eq, type SQL } from 'drizzle-orm'

import { db } from '../db/db'
import {
  approvals,
  leaveRequests,
  overtimeRequests,
  requestStatusEnum,
  requestTypeEnum,
} from '../db/schema'
import { presentApprovalStatus } from '../lib/approval'

const RequestStatus = z.enum(requestStatusEnum.enumValues)
const ApprovalStatus = z.enum([...requestStatusEnum.enumValues, 'BLOCKED'] as const)
const RequestType = z.enum(requestTypeEnum.enumValues)
type RequestTypeValue = (typeof requestTypeEnum.enumValues)[number]

const ApprovalResponse = z.object({
  id: z.string().uuid(),
  requestId: z.string().uuid(),
  requestType: RequestType,
  approverId: z.string().uuid(),
  approverLevel: z.string(),
  stage: z.number().int(),
  status: ApprovalStatus,
  comments: z.string().nullable(),
  decidedAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime().nullable(),
})

const ApprovalListQuery = z.object({
  approverId: z.string().uuid().optional(),
  status: ApprovalStatus.optional(),
  requestId: z.string().uuid().optional(),
  requestType: RequestType.optional(),
})

const ApprovalDecision = z.object({
  status: z.enum(['APPROVED', 'REJECTED']),
  comments: z.string().max(2000).optional(),
})

const asDateTimeString = (value: Date | string | null | undefined) => {
  if (!value) return null
  if (value instanceof Date) return value.toISOString()
  return value
}

type ApprovalResponseType = z.infer<typeof ApprovalResponse>
type ApprovalDbStatus = (typeof requestStatusEnum.enumValues)[number]

const mapApproval = (row: typeof approvals.$inferSelect): ApprovalResponseType => ({
  id: row.id,
  requestId: row.requestId,
  requestType: row.requestType,
  approverId: row.approverId,
  approverLevel: row.approverLevel,
  stage: row.stage,
  status: presentApprovalStatus(row.status) as ApprovalResponseType['status'],
  comments: row.comments,
  decidedAt: asDateTimeString(row.decidedAt),
  createdAt: asDateTimeString(row.createdAt),
})

const resolveRequestStatus = async (requestType: RequestTypeValue, requestId: string) => {
  const approvalRows = await db
    .select()
    .from(approvals)
    .where(and(eq(approvals.requestType, requestType), eq(approvals.requestId, requestId)))
  if (approvalRows.length === 0) return 'PENDING' as const

  if (approvalRows.some((row) => row.status === 'REJECTED')) return 'REJECTED' as const

  const effectiveRows = approvalRows.filter((row) => row.status !== 'CANCELLED')
  if (effectiveRows.length > 0 && effectiveRows.every((row) => row.status === 'APPROVED')) return 'APPROVED' as const

  return 'PENDING' as const
}

const syncRequestStatus = async (requestType: RequestTypeValue, requestId: string) => {
  const nextStatus = await resolveRequestStatus(requestType, requestId)

  if (requestType === 'OVERTIME') {
    const [current] = await db
      .select({ status: overtimeRequests.status })
      .from(overtimeRequests)
      .where(eq(overtimeRequests.id, requestId))
    if (!current || current.status === nextStatus) return

    await db
      .update(overtimeRequests)
      .set({ status: nextStatus, updatedAt: new Date() })
      .where(eq(overtimeRequests.id, requestId))
    return
  }

  const [current] = await db
    .select({ status: leaveRequests.status })
    .from(leaveRequests)
    .where(eq(leaveRequests.id, requestId))
  if (!current || current.status === nextStatus) return

  await db
    .update(leaveRequests)
    .set({ status: nextStatus, updatedAt: new Date() })
    .where(eq(leaveRequests.id, requestId))
}

export function registerApprovalRoutes(app: OpenAPIHono) {
  // Lists approvals for dashboards or approver inbox filters.
  app.openapi(
    {
      method: 'get',
      path: '/approvals',
      tags: ['Approvals'],
      request: { query: ApprovalListQuery },
      responses: {
        200: {
          description: 'Approvals list',
          content: { 'application/json': { schema: ApprovalResponse.array() } },
        },
      },
    },
    async (c) => {
      const filters = c.req.valid('query')

      const conditions: SQL<unknown>[] = []
      if (filters.approverId) conditions.push(eq(approvals.approverId, filters.approverId))
      if (filters.status) {
        const statusValue: ApprovalDbStatus = filters.status === 'BLOCKED' ? 'CANCELLED' : filters.status
        conditions.push(eq(approvals.status, statusValue))
      }
      if (filters.requestId) conditions.push(eq(approvals.requestId, filters.requestId))
      if (filters.requestType) conditions.push(eq(approvals.requestType, filters.requestType))

      const predicate =
        conditions.length === 0 ? undefined : conditions.length === 1 ? conditions[0] : and(...conditions)

      const rows = predicate
        ? await db.select().from(approvals).where(predicate).orderBy(approvals.stage, approvals.createdAt)
        : await db.select().from(approvals).orderBy(approvals.stage, approvals.createdAt)

      return c.json(rows.map(mapApproval))
    },
  )

  // Records an approver decision and syncs the parent request status.
  app.openapi(
    {
      method: 'patch',
      path: '/approvals/{id}',
      tags: ['Approvals'],
      request: {
        params: z.object({ id: z.string().uuid() }),
        body: { required: true, content: { 'application/json': { schema: ApprovalDecision } } },
      },
      responses: {
        200: { description: 'Approval updated', content: { 'application/json': { schema: ApprovalResponse } } },
        404: { description: 'Approval not found' },
        409: { description: 'Approval already decided' },
      },
    },
    async (c) => {
      const { id } = c.req.valid('param')
      const payload = ApprovalDecision.parse(await c.req.json())

      const [existing] = await db.select().from(approvals).where(eq(approvals.id, id))
      if (!existing) return c.json({ error: 'Approval not found' }, 404)
      if (existing.status !== 'PENDING') return c.json({ error: 'Approval already decided' }, 409)

      const [updated] = await db
        .update(approvals)
        .set({
          status: payload.status,
          comments: payload.comments ?? null,
          decidedAt: new Date(),
        })
        .where(eq(approvals.id, id))
        .returning()

      await syncRequestStatus(existing.requestType, existing.requestId)
      return c.json(mapApproval(updated))
    },
  )
}

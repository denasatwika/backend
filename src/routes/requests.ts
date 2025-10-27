import { and, eq, inArray } from 'drizzle-orm'
import type { InferSelectModel } from 'drizzle-orm'
import { OpenAPIHono } from '@hono/zod-openapi'
import { z } from '@hono/zod-openapi'

import { db } from '../db/db'
import {
  approvals,
  employeeLevelEnum,
  leaveRequests,
  leaveTypeEnum,
  overtimeRequests,
  requestStatusEnum,
  requestTypeEnum,
} from '../db/schema'
import {
  RequestAttachmentResponse,
  fetchAttachmentsForRequests,
  mapAttachmentRow,
  type RequestAttachmentRow,
} from './attachment-utils'
import { presentApprovalStatus } from '../lib/approval'

type OvertimeRow = InferSelectModel<typeof overtimeRequests>
type LeaveRow = InferSelectModel<typeof leaveRequests>
type ApprovalRow = InferSelectModel<typeof approvals>

type RequestRecord =
  | { type: 'OVERTIME'; value: OvertimeRow }
  | { type: 'LEAVE'; value: LeaveRow }

type RequestTypeValue = (typeof requestTypeEnum.enumValues)[number]

const RequestType = z.enum(requestTypeEnum.enumValues)
const RequestStatus = z.enum(requestStatusEnum.enumValues)
const LeaveType = z.enum(leaveTypeEnum.enumValues)
const EmployeeLevel = z.enum(employeeLevelEnum.enumValues)
const ApprovalPresentationStatus = z.enum(['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'BLOCKED'])

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

const AttachmentResponse = RequestAttachmentResponse

const ApprovalResponse = z.object({
  id: z.string().uuid(),
  requestId: z.string().uuid(),
  requestType: RequestType,
  approverId: z.string().uuid(),
  approverLevel: EmployeeLevel,
  stage: z.number().int(),
  status: ApprovalPresentationStatus,
  comments: z.string().nullable(),
  decidedAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime().nullable(),
})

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
    attachments: AttachmentResponse.array(),
    approvals: ApprovalResponse.array(),
    createdAt: z.string().datetime().nullable(),
    updatedAt: z.string().datetime().nullable(),
  })
  .openapi('Request')

type ApprovalResponseType = z.infer<typeof ApprovalResponse>
type RequestResponseType = z.infer<typeof RequestResponse>

const attachmentKey = (type: RequestTypeValue, id: string) => `${type}:${id}`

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

const mapApproval = (row: ApprovalRow): ApprovalResponseType => ({
  id: row.id,
  requestId: row.requestId,
  requestType: row.requestType,
  approverId: row.approverId,
  approverLevel: row.approverLevel,
  stage: row.stage,
  status: presentApprovalStatus(row.status),
  comments: row.comments ?? null,
  decidedAt: asDateTimeString(row.decidedAt),
  createdAt: asDateTimeString(row.createdAt),
})

const mapOvertimeRow = (row: OvertimeRow, attachments: RequestAttachmentRow[] = []): RequestResponseType => ({
  id: row.id,
  requesterId: row.requesterId,
  type: 'OVERTIME',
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
  attachments: attachments.map(mapAttachmentRow),
  approvals: [],
  createdAt: asDateTimeString(row.createdAt),
  updatedAt: asDateTimeString(row.updatedAt),
})

const mapLeaveRow = (row: LeaveRow, attachments: RequestAttachmentRow[] = []): RequestResponseType => ({
  id: row.id,
  requesterId: row.requesterId,
  type: 'LEAVE',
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
  attachments: attachments.map(mapAttachmentRow),
  approvals: [],
  createdAt: asDateTimeString(row.createdAt),
  updatedAt: asDateTimeString(row.updatedAt),
})

const fetchApprovalsForRequests = async (
  type: RequestTypeValue,
  requestIds: readonly string[],
): Promise<Map<string, ApprovalResponseType[]>> => {
  const map = new Map<string, ApprovalResponseType[]>()
  if (requestIds.length === 0) return map

  const rows = await db
    .select()
    .from(approvals)
    .where(
      and(
        eq(approvals.requestType, type),
        inArray(approvals.requestId, requestIds as string[]),
      ),
    )
    .orderBy(approvals.stage)

  for (const row of rows) {
    const bucket = map.get(row.requestId)
    const approval = mapApproval(row)
    if (bucket) {
      bucket.push(approval)
    } else {
      map.set(row.requestId, [approval])
    }
  }

  return map
}

const fetchRequestRecordById = async (id: string): Promise<RequestRecord | null> => {
  const [overtime] = await db.select().from(overtimeRequests).where(eq(overtimeRequests.id, id))
  if (overtime) return { type: 'OVERTIME', value: overtime }

  const [leave] = await db.select().from(leaveRequests).where(eq(leaveRequests.id, id))
  if (leave) return { type: 'LEAVE', value: leave }

  return null
}

const attachApprovals = (record: RequestResponseType, approvalsList: ApprovalResponseType[]) => ({
  ...record,
  approvals: approvalsList,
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
      const results: RequestResponseType[] = []

      if (!type || type === 'OVERTIME') {
        const rows = status
          ? await db.select().from(overtimeRequests).where(eq(overtimeRequests.status, status))
          : await db.select().from(overtimeRequests)

        const attachmentMap = await fetchAttachmentsForRequests(
          db,
          'OVERTIME',
          rows.map((row) => row.id),
        )
        const approvalMap = await fetchApprovalsForRequests(
          'OVERTIME',
          rows.map((row) => row.id),
        )

        results.push(
          ...rows.map((row) =>
            attachApprovals(
              mapOvertimeRow(row, attachmentMap.get(attachmentKey('OVERTIME', row.id)) ?? []),
              approvalMap.get(row.id) ?? [],
            ),
          ),
        )
      }

      if (!type || type === 'LEAVE') {
        const rows = status
          ? await db.select().from(leaveRequests).where(eq(leaveRequests.status, status))
          : await db.select().from(leaveRequests)

        const attachmentMap = await fetchAttachmentsForRequests(
          db,
          'LEAVE',
          rows.map((row) => row.id),
        )
        const approvalMap = await fetchApprovalsForRequests(
          'LEAVE',
          rows.map((row) => row.id),
        )

        results.push(
          ...rows.map((row) =>
            attachApprovals(
              mapLeaveRow(row, attachmentMap.get(attachmentKey('LEAVE', row.id)) ?? []),
              approvalMap.get(row.id) ?? [],
            ),
          ),
        )
      }

      return c.json(results)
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
      const record = await fetchRequestRecordById(id)
      if (!record) return c.json({ error: 'Request not found' }, 404)

      const attachmentMap = await fetchAttachmentsForRequests(db, record.type, [record.value.id])
      const approvalsMap = await fetchApprovalsForRequests(record.type, [record.value.id])
      const attachments = attachmentMap.get(attachmentKey(record.type, record.value.id)) ?? []
      const approvalsList = approvalsMap.get(record.value.id) ?? []

      const response =
        record.type === 'OVERTIME'
          ? attachApprovals(mapOvertimeRow(record.value, attachments), approvalsList)
          : attachApprovals(mapLeaveRow(record.value, attachments), approvalsList)

      return c.json(response)
    },
  )
}

import type { AuthVariables } from '../types/hono'
import { OpenAPIHono } from '@hono/zod-openapi'
import { z } from '@hono/zod-openapi'
import { count, eq } from 'drizzle-orm'

import { db } from '../db/db'
import { approvals, leaveRequests, leaveTypeEnum, overtimeRequests, requestStatusEnum } from '../db/schema'

const RequestStatus = z.enum(requestStatusEnum.enumValues)
const LeaveType = z.enum(leaveTypeEnum.enumValues)

const PendingLeaveByType = z.object({
  leaveType: LeaveType,
  total: z.number().int(),
})

const RequestsSummary = z.object({
  leavePendingTotal: z.number().int(),
  leavePendingByType: PendingLeaveByType.array(),
  overtimePendingTotal: z.number().int(),
  approvalsPendingTotal: z.number().int(),
})

const AttendanceToday = z.object({
  present: z.number().int().nullable(),
  absent: z.number().int().nullable(),
  late: z.number().int().nullable(),
  onLeave: z.number().int().nullable(),
  ratio: z.number().nullable(),
})

const AttendanceWeeklyItem = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  present: z.number().int(),
})

const AttendanceEventItem = z.object({
  employeeId: z.uuid(),
  name: z.string(),
  time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
  event: z.string(),
})

const AbsenceItem = z.object({
  employeeId: z.uuid(),
  name: z.string(),
  reason: z.string().nullable(),
})

const DashboardResponse = z.object({
  requests: RequestsSummary,
  attendance: z.object({
    today: AttendanceToday.nullable(),
    week: AttendanceWeeklyItem.array(),
    recentEvents: AttendanceEventItem.array(),
    absentees: AbsenceItem.array(),
  }),
})

const toInt = (value: unknown) => {
  if (value == null) return 0
  const num = Number(value)
  return Number.isFinite(num) ? num : 0
}

const fetchPendingLeaveSummary = async () => {
  const pendingCount = count().as('total')

  const [pendingLeave] = await db
    .select({ total: pendingCount })
    .from(leaveRequests)
    .where(eq(leaveRequests.status, 'PENDING'))

  const leaveByType = await db
    .select({
      leaveType: leaveRequests.leaveType,
      total: pendingCount,
    })
    .from(leaveRequests)
    .where(eq(leaveRequests.status, 'PENDING'))
    .groupBy(leaveRequests.leaveType)

  return {
    leavePendingTotal: toInt(pendingLeave?.total),
    leavePendingByType: leaveByType.map((row) => ({
      leaveType: row.leaveType,
      total: toInt(row.total),
    })),
  }
}

const fetchPendingOvertimeSummary = async () => {
  const pendingCount = count().as('total')
  const [pendingOvertime] = await db
    .select({ total: pendingCount })
    .from(overtimeRequests)
    .where(eq(overtimeRequests.status, 'PENDING'))

  return {
    overtimePendingTotal: toInt(pendingOvertime?.total),
  }
}

const fetchPendingApprovalSummary = async () => {
  const pendingCount = count().as('total')
  const [pendingApprovals] = await db
    .select({ total: pendingCount })
    .from(approvals)
    .where(eq(approvals.status, 'PENDING'))

  return {
    approvalsPendingTotal: toInt(pendingApprovals?.total),
  }
}

export function registerAdminDashboardRoutes(app: OpenAPIHono<{ Variables: AuthVariables }>) {
  app.openapi(
    {
      method: 'get',
      path: '/admin/dashboard',
      tags: ['Admin'],
      responses: {
        200: {
          description: 'Admin dashboard summary',
          content: { 'application/json': { schema: DashboardResponse } },
        },
      },
    },
    async (c) => {
      const [leaveSummary, overtimeSummary, approvalsSummary] = await Promise.all([
        fetchPendingLeaveSummary(),
        fetchPendingOvertimeSummary(),
        fetchPendingApprovalSummary(),
      ])

      const response = DashboardResponse.parse({
        requests: {
          ...leaveSummary,
          ...overtimeSummary,
          ...approvalsSummary,
        },
        attendance: {
          today: {
            present: null,
            absent: null,
            late: null,
            onLeave: null,
            ratio: null,
          },
          week: [],
          recentEvents: [],
          absentees: [],
        },
      })

      return c.json(response)
    },
  )
}

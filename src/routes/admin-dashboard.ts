import type { AuthVariables } from '../types/hono'
import { OpenAPIHono } from '@hono/zod-openapi'
import { z } from '@hono/zod-openapi'
import { count, eq } from 'drizzle-orm'
import { getAddress } from 'viem'

import { db } from '../db/db'
import { approvals, leaveRequests, leaveTypeEnum, overtimeRequests, requestStatusEnum, employees, wallets } from '../db/schema'
import { CutiTokenClient } from '../lib/cutitoken-client'
import { getEnv } from '../config/env'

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

  // Allocate CUTI tokens to all employees
  app.openapi(
    {
      method: 'post',
      path: '/admin/allocate-cuti-tokens',
      tags: ['Admin'],
      request: {
        body: {
          content: {
            'application/json': {
              schema: z.object({
                tokenAmount: z.number().int().min(1).optional().default(12),
              }),
            },
          },
        },
      },
      responses: {
        200: {
          description: 'CUTI tokens allocated successfully',
          content: {
            'application/json': {
              schema: z.object({
                message: z.string(),
                txHash: z.string(),
                allocated: z.number().int(),
                totalTokens: z.number().int(),
                employees: z.array(
                  z.object({
                    employeeId: z.string().uuid(),
                    fullName: z.string(),
                    walletAddress: z.string(),
                    amount: z.number().int(),
                  }),
                ),
              }),
            },
          },
        },
        400: {
          description: 'Bad request',
          content: {
            'application/json': {
              schema: z.object({ error: z.string() }),
            },
          },
        },
        500: {
          description: 'Internal server error',
          content: {
            'application/json': {
              schema: z.object({ error: z.string() }),
            },
          },
        },
      },
    },
    async (c) => {
      try {
        const { tokenAmount = 12 } = await c.req.json()
        const env = getEnv()
        const cutiTokenAddress = env.CUTI_TOKEN_ADDRESS as `0x${string}`

        if (!cutiTokenAddress) {
          return c.json({ error: 'CUTI token address not configured' }, 500)
        }

        const cutiClient = new CutiTokenClient(cutiTokenAddress)

        // Get all employees with their primary wallet
        const allEmployees = await db
          .select({
            id: employees.id,
            fullName: employees.fullName,
            email: employees.email,
            level: employees.level,
          })
          .from(employees)

        const employeeAddresses: `0x${string}`[] = []
        const amounts: bigint[] = []
        const employeeDetails: {
          employeeId: string
          fullName: string
          walletAddress: string
          amount: number
        }[] = []

        for (const employee of allEmployees) {
          // Get primary wallet
          const [wallet] = await db
            .select()
            .from(wallets)
            .where(eq(wallets.employeeId, employee.id))
            .limit(1)

          if (!wallet) {
            console.log(`[allocate-cuti-tokens] ${employee.fullName} has no wallet, skipping...`)
            continue
          }

          const amount = BigInt(tokenAmount)
          employeeAddresses.push(getAddress(wallet.address) as `0x${string}`)
          amounts.push(amount)

          employeeDetails.push({
            employeeId: employee.id,
            fullName: employee.fullName,
            walletAddress: wallet.address,
            amount: tokenAmount,
          })
        }

        if (employeeAddresses.length === 0) {
          return c.json({ error: 'No employees with wallets found' }, 400)
        }

        // Batch allocate
        console.log(`[allocate-cuti-tokens] Allocating tokens to ${employeeAddresses.length} employees...`)
        const txHash = await cutiClient.batchAllocateAnnualLeave(employeeAddresses, amounts)
        console.log(`[allocate-cuti-tokens] Transaction sent: ${txHash}`)

        // Wait for confirmation (optional - can be removed if you want async response)
        await cutiClient.waitForReceipt(txHash)
        console.log(`[allocate-cuti-tokens] Transaction confirmed`)

        return c.json({
          message: 'CUTI tokens allocated successfully',
          txHash,
          allocated: employeeAddresses.length,
          totalTokens: employeeAddresses.length * tokenAmount,
          employees: employeeDetails,
        })
      } catch (error) {
        console.error('[allocate-cuti-tokens] Error:', error)
        const message = error instanceof Error ? error.message : 'Failed to allocate CUTI tokens'
        return c.json({ error: message }, 500)
      }
    },
  )
}

import { randomUUID } from 'node:crypto'

import { and, eq, gt } from 'drizzle-orm'

import { db, type DB } from '../db/db'
import { approvals, departmentApprovers, employees, leaveRequests, overtimeRequests, requestStatusEnum } from '../db/schema'


export type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0]
export type Executor = DB | Transaction

export const LEVEL_ORDER = {
  EMPLOYEE: 0,
  SUPERVISOR: 1,
  CHIEF: 2,
  HR: 3,
} as const

export const STAGE_TO_LEVEL = {
  1: 'SUPERVISOR',
  2: 'CHIEF',
  3: 'HR',
} as const

export type EmpLevel = keyof typeof LEVEL_ORDER
export type Stage = keyof typeof STAGE_TO_LEVEL

const BLOCKED_STATUS: (typeof requestStatusEnum.enumValues)[number] = 'CANCELLED'

export class ApprovalError extends Error {
  constructor(public status: number, message: string) {
    super(message)
    this.name = 'ApprovalError'
  }
}

type PlannedApproval = {
  approverId: string
  stage: number
  approverLevel: EmpLevel
}

const asEmpLevel = (value: string): EmpLevel => {
  if (value in LEVEL_ORDER) {
    return value as EmpLevel
  }
  throw new Error(`Unknown employee level: ${value}`)
}

const asStage = (value: number): Stage | null => {
  if (value === 1 || value === 2 || value === 3) {
    return value as Stage
  }
  return null
}

export const planApprovals = async (executor: Executor, opts: { requesterId: string }): Promise<PlannedApproval[]> => {
  const [requester] = await executor
    .select({
      id: employees.id,
      level: employees.level,
      departmentId: employees.departmentId,
      isActive: employees.isActive,
    })
    .from(employees)
    .where(eq(employees.id, opts.requesterId))

  if (!requester) {
    throw new ApprovalError(404, 'Requester not found')
  }

  if (!requester.isActive) {
    throw new ApprovalError(422, 'Inactive employees cannot submit approval requests')
  }

  const approverRows: Array<{ employeeId: string; stage: number; isActive: boolean }> = await executor
    .select({
      employeeId: departmentApprovers.employeeId,
      stage: departmentApprovers.approverStage,
      isActive: employees.isActive,
    })
    .from(departmentApprovers)
    .innerJoin(employees, eq(employees.id, departmentApprovers.employeeId))
    .where(eq(departmentApprovers.departmentId, requester.departmentId))
    .orderBy(departmentApprovers.approverStage, employees.fullName)

  const requesterLevel = asEmpLevel(requester.level)
  const requesterRank = LEVEL_ORDER[requesterLevel]

  const filtered = approverRows
    .map(({ employeeId, stage, isActive }) => {
      const stageKey = asStage(stage)
      if (!stageKey) return null
      const level = STAGE_TO_LEVEL[stageKey]
      const approverLevel = asEmpLevel(level)
      return { employeeId, stage: stageKey, approverLevel, isActive }
    })
    .filter((item): item is { employeeId: string; stage: Stage; approverLevel: EmpLevel; isActive: boolean } => !!item)
    .filter((item) => item.isActive)
    .filter((item) => {
      // Block self-approval
      if (item.employeeId === requester.id) return false

      const approverRank = LEVEL_ORDER[item.approverLevel]

      // For EMPLOYEE: Only higher levels (preserve current behavior)
      if (requesterLevel === 'EMPLOYEE') {
        return approverRank > requesterRank
      }

      // For SUPERVISOR and HR: Allow CHIEF and HR levels (rank >= 2)
      // This enables: SUPERVISOR → Chief + HR, HR → Chief (self excluded above)
      return approverRank >= 2
    })
    .sort((a, b) => a.stage - b.stage)

  if (filtered.length === 0) {
    throw new ApprovalError(
      422,
      'No approver chain available. Adjust department approvers or requester level to continue.',
    )
  }

  return filtered.map((item, index) => ({
    approverId: item.employeeId,
    stage: index + 1,
    approverLevel: item.approverLevel,
  }))
}

export const materializeLeaveApprovals = async (executor: Executor, leaveRequestId: string, chain: PlannedApproval[]) => {
  if (chain.length === 0) return

  const now = new Date()
  await executor.insert(approvals).values(
    chain.map((step, index) => ({
      id: randomUUID(),
      requestType: 'LEAVE' as const,
      requestId: leaveRequestId,
      approverId: step.approverId,
      approverLevel: step.approverLevel,
      stage: index + 1,
    })),
  )
}

export const materializeOvertimeApprovals = async (
  executor: Executor,
  overtimeRequestId: string,
  chain: PlannedApproval[],
) => {
  if (chain.length === 0) return

  const now = new Date()
  await executor.insert(approvals).values(
    chain.map((step, index) => ({
      id: randomUUID(),
      requestType: 'OVERTIME' as const,
      requestId: overtimeRequestId,
      approverId: step.approverId,
      approverLevel: step.approverLevel,
      stage: index + 1,
    })),
  )
}

export const getCurrentPendingLeaveApproval = async (executor: Executor, leaveRequestId: string) => {
  const [row] = await executor
    .select()
    .from(approvals)
    .where(
      and(
        eq(approvals.requestType, 'LEAVE'),
        eq(approvals.requestId, leaveRequestId),
        eq(approvals.status, 'PENDING'),
      ),
    )
    .orderBy(approvals.stage)
    .limit(1)
  return row ?? null
}

export const getCurrentPendingOvertimeApproval = async (executor: Executor, overtimeRequestId: string) => {
  const [row] = await executor
    .select()
    .from(approvals)
    .where(
      and(
        eq(approvals.requestType, 'OVERTIME'),
        eq(approvals.requestId, overtimeRequestId),
        eq(approvals.status, 'PENDING'),
      ),
    )
    .orderBy(approvals.stage)
    .limit(1)
  return row ?? null
}

const ensureActorCanDecide = async (executor: Executor, actorId: string) => {
  const [actor] = await executor
    .select({
      id: employees.id,
      role: employees.role,
      isActive: employees.isActive,
    })
    .from(employees)
    .where(eq(employees.id, actorId))

  if (!actor) {
    throw new ApprovalError(404, 'Actor not found')
  }

  if (!actor.isActive) {
    throw new ApprovalError(403, 'Inactive employees cannot approve or reject requests')
  }

  if (actor.role !== 'APPROVER' && actor.role !== 'ADMIN') {
    throw new ApprovalError(403, 'You are not permitted to approve or reject this request')
  }
}

export const approveLeave = async (executor: Executor, leaveRequestId: string, actorId: string, comments?: string) => {
  await ensureActorCanDecide(executor, actorId)

  const current = await getCurrentPendingLeaveApproval(executor, leaveRequestId)
  if (!current) {
    throw new ApprovalError(409, 'No pending approval stage to approve')
  }

  if (current.approverId !== actorId) {
    throw new ApprovalError(403, 'You are not assigned to the current approval stage')
  }

  const now = new Date()
  const { rowCount } = await executor
    .update(approvals)
    .set({
      status: 'APPROVED',
      comments: comments ?? null,
      decidedAt: now,
    })
    .where(
      and(
        eq(approvals.id, current.id),
        eq(approvals.status, 'PENDING'),
        eq(approvals.requestType, 'LEAVE'),
      ),
    )

  if (rowCount === 0) {
    throw new ApprovalError(409, 'Approval stage is no longer pending')
  }

  const [next] = await executor
    .select()
    .from(approvals)
    .where(
      and(
        eq(approvals.requestType, 'LEAVE'),
        eq(approvals.requestId, leaveRequestId),
        gt(approvals.stage, current.stage),
      ),
    )
    .orderBy(approvals.stage)
    .limit(1)

  if (next) {
    await executor
      .update(approvals)
      .set({
        status: 'PENDING',
        comments: null,
        decidedAt: null,
      })
      .where(eq(approvals.id, next.id))
    return
  }

  await executor
    .update(leaveRequests)
    .set({ status: 'APPROVED', updatedAt: now })
    .where(eq(leaveRequests.id, leaveRequestId))
}

export const rejectLeave = async (executor: Executor, leaveRequestId: string, actorId: string, comments?: string) => {
  await ensureActorCanDecide(executor, actorId)

  const current = await getCurrentPendingLeaveApproval(executor, leaveRequestId)
  if (!current) {
    throw new ApprovalError(409, 'No pending approval stage to reject')
  }

  if (current.approverId !== actorId) {
    throw new ApprovalError(403, 'You are not assigned to the current approval stage')
  }

  const now = new Date()
  const { rowCount } = await executor
    .update(approvals)
    .set({
      status: 'REJECTED',
      comments: comments ?? null,
      decidedAt: now,
    })
    .where(and(eq(approvals.id, current.id), eq(approvals.status, 'PENDING')))

  if (rowCount === 0) {
    throw new ApprovalError(409, 'Approval stage is no longer pending')
  }

  await executor
    .update(leaveRequests)
    .set({ status: 'REJECTED', updatedAt: now })
    .where(eq(leaveRequests.id, leaveRequestId))
}

export const approveOvertime = async (
  executor: Executor,
  overtimeRequestId: string,
  actorId: string,
  comments?: string,
) => {
  await ensureActorCanDecide(executor, actorId)

  const current = await getCurrentPendingOvertimeApproval(executor, overtimeRequestId)
  if (!current) {
    throw new ApprovalError(409, 'No pending approval stage to approve')
  }

  if (current.approverId !== actorId) {
    throw new ApprovalError(403, 'You are not assigned to the current approval stage')
  }

  const now = new Date()
  const { rowCount } = await executor
    .update(approvals)
    .set({
      status: 'APPROVED',
      comments: comments ?? null,
      decidedAt: now,
    })
    .where(
      and(
        eq(approvals.id, current.id),
        eq(approvals.status, 'PENDING'),
        eq(approvals.requestType, 'OVERTIME'),
      ),
    )

  if (rowCount === 0) {
    throw new ApprovalError(409, 'Approval stage is no longer pending')
  }

  const [next] = await executor
    .select()
    .from(approvals)
    .where(
      and(
        eq(approvals.requestId, overtimeRequestId),
        eq(approvals.requestType, 'OVERTIME'),
        gt(approvals.stage, current.stage),
      ),
    )
    .orderBy(approvals.stage)
    .limit(1)

  if (next) {
    await executor
      .update(approvals)
      .set({
        status: 'PENDING',
        comments: null,
        decidedAt: null,
      })
      .where(eq(approvals.id, next.id))
    return
  }

  await executor
    .update(overtimeRequests)
    .set({ status: 'APPROVED', updatedAt: now })
    .where(eq(overtimeRequests.id, overtimeRequestId))
}

export const rejectOvertime = async (
  executor: Executor,
  overtimeRequestId: string,
  actorId: string,
  comments?: string,
) => {
  await ensureActorCanDecide(executor, actorId)

  const current = await getCurrentPendingOvertimeApproval(executor, overtimeRequestId)
  if (!current) {
    throw new ApprovalError(409, 'No pending approval stage to reject')
  }

  if (current.approverId !== actorId) {
    throw new ApprovalError(403, 'You are not assigned to the current approval stage')
  }

  const now = new Date()
  const { rowCount } = await executor
    .update(approvals)
    .set({
      status: 'REJECTED',
      comments: comments ?? null,
      decidedAt: now,
    })
    .where(
      and(
        eq(approvals.id, current.id),
        eq(approvals.status, 'PENDING'),
        eq(approvals.requestType, 'OVERTIME'),
      ),
    )

  if (rowCount === 0) {
    throw new ApprovalError(409, 'Approval stage is no longer pending')
  }

  await executor
    .update(overtimeRequests)
    .set({ status: 'REJECTED', updatedAt: now })
    .where(eq(overtimeRequests.id, overtimeRequestId))
}

export const presentApprovalStatus = (
  status: (typeof requestStatusEnum.enumValues)[number],
): 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED' | 'BLOCKED' => {
  if (status === BLOCKED_STATUS) {
    return 'BLOCKED'
  }
  return status
}

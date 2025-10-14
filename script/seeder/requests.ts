// src/seeds/requests.ts
import { eq } from "drizzle-orm"

import { db } from "../../src/db/db"
import { requests, approvals, employees, overtimeRequests, leaveRequests } from "../../src/db/schema"
import { ensureBy, findOneBy, whereEq } from "./utils"

async function getEmployeeIdByEmail(email: string) {
  const row = await findOneBy(db, employees, eq(employees.email, email))
  if (!row) {
    throw new Error(`Employee with email ${email} not found. Seed employees first.`)
  }
  return row.id
}

type BaseRequestSeed = {
  id: string
  code: string
  requesterEmail: string
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED'
  notes?: string
}

type OvertimeRequestSeed = BaseRequestSeed & {
  overtimeDate: string
  overtimeStartTime: string
  overtimeEndTime: string
  overtimeHours: number
  overtimeReason: string
}

type LeaveRequestSeed = BaseRequestSeed & {
  leaveType: 'ANNUAL' | 'SICK' | 'UNPAID' | 'EMERGENCY' | 'MATERNITY' | 'PATERNITY'
  leaveStartDate: string
  leaveEndDate: string
  leaveDays: number
  leaveReason: string
}

const overtimeRequestSeeds: readonly OvertimeRequestSeed[] = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    code: 'REQ-OT-001',
    requesterEmail: 'alice.production@example.com',
    status: 'APPROVED',
    overtimeDate: '2024-06-01',
    overtimeStartTime: '18:00',
    overtimeEndTime: '21:00',
    overtimeHours: 3,
    overtimeReason: 'Finish urgent production batch',
    notes: 'Approved by supervisor.',
  },
] as const

const leaveRequestSeeds: readonly LeaveRequestSeed[] = [
  {
    id: '22222222-2222-4222-8222-222222222222',
    code: 'REQ-LV-001',
    requesterEmail: 'cara.business@example.com',
    status: 'PENDING',
    leaveType: 'ANNUAL',
    leaveStartDate: '2024-07-15',
    leaveEndDate: '2024-07-19',
    leaveDays: 5,
    leaveReason: 'Family trip',
    notes: 'Awaiting approval from CHIEF.',
  },
] as const

type ApprovalSeed = {
  id: string
  requestCode: string
  approverEmail: string
  approverLevel: 'EMPLOYEE' | 'SUPERVISOR' | 'CHIEF' | 'HR'
  stage: number
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED'
  comments?: string
  decidedAt?: string
}

const approvalSeeds: readonly ApprovalSeed[] = [
  {
    id: 'aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
    requestCode: 'REQ-OT-001',
    approverEmail: 'bob.supervisor@example.com',
    approverLevel: 'SUPERVISOR',
    stage: 1,
    status: 'APPROVED',
    comments: 'Good job handling the overtime.',
    decidedAt: '2024-06-02T09:00:00.000Z',
  },
  {
    id: 'bbbbbbb2-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
    requestCode: 'REQ-LV-001',
    approverEmail: 'greatta.agatha@example.com',
    approverLevel: 'HR',
    stage: 1,
    status: 'PENDING',
    comments: 'Waiting for final confirmation.',
  },
] as const

export async function seedRequestsAndApprovals() {
  const requestIdByCode = new Map<string, string>()

  for (const row of overtimeRequestSeeds) {
    const requesterId = await getEmployeeIdByEmail(row.requesterEmail)

    await ensureBy(db, requests, whereEq(requests.id, row.id), {
      id: row.id,
      requesterId,
      type: 'OVERTIME',
      status: row.status,
      notes: row.notes ?? null,
      attachmentUrl: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    })

    await ensureBy(db, overtimeRequests, whereEq(overtimeRequests.requestId, row.id), {
      requestId: row.id,
      overtimeDate: row.overtimeDate,
      overtimeStartTime: `${row.overtimeStartTime}:00`,
      overtimeEndTime: `${row.overtimeEndTime}:00`,
      overtimeHours: row.overtimeHours,
      overtimeReason: row.overtimeReason,
    })

    requestIdByCode.set(row.code, row.id)
    console.log(`📝 overtime_requests: ensured ${row.code}`)
  }

  for (const row of leaveRequestSeeds) {
    const requesterId = await getEmployeeIdByEmail(row.requesterEmail)

    await ensureBy(db, requests, whereEq(requests.id, row.id), {
      id: row.id,
      requesterId,
      type: 'LEAVE',
      status: row.status,
      notes: row.notes ?? null,
      attachmentUrl: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    })

    await ensureBy(db, leaveRequests, whereEq(leaveRequests.requestId, row.id), {
      requestId: row.id,
      leaveType: row.leaveType,
      leaveStartDate: row.leaveStartDate,
      leaveEndDate: row.leaveEndDate,
      leaveDays: row.leaveDays,
      leaveReason: row.leaveReason,
    })

    requestIdByCode.set(row.code, row.id)
    console.log(`📝 leave_requests: ensured ${row.code}`)
  }

  for (const row of approvalSeeds) {
    const requestId = requestIdByCode.get(row.requestCode)
    if (!requestId) {
      throw new Error(`Request with code ${row.requestCode} not seeded yet.`)
    }

    const approverId = await getEmployeeIdByEmail(row.approverEmail)

    await ensureBy(db, approvals, whereEq(approvals.id, row.id), {
      id: row.id,
      requestId,
      approverId,
      approverLevel: row.approverLevel,
      stage: row.stage,
      status: row.status,
      comments: row.comments ?? null,
      decidedAt: row.decidedAt ? new Date(row.decidedAt) : null,
      createdAt: new Date(),
    })

    console.log(`✅ approvals: ensured ${row.requestCode} / stage ${row.stage}`)
  }
}

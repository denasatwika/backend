import { eq, inArray } from 'drizzle-orm'

import { db, type DB } from '../db/db'
import {
  departments,
  employees,
  leaveRequests,
  overtimeRequests,
  requestTypeEnum,
} from '../db/schema'

export type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0]
export type Executor = DB | Transaction

export type RequestTypeValue = (typeof requestTypeEnum.enumValues)[number]

export type RequesterMeta = {
  requesterId: string
  requesterName: string | null
  requesterDepartment: string | null
}

export const approvalKey = (type: RequestTypeValue, id: string) => `${type}:${id}` as const

const selectRequesterFields = {
  requesterId: employees.id,
  requesterName: employees.fullName,
  requesterDepartment: departments.name,
}

const fetchLeaveRequesterMeta = async (executor: Executor, ids: readonly string[]) => {
  if (ids.length === 0) return new Map<string, RequesterMeta>()

  const rows = await executor
    .select({
      id: leaveRequests.id,
      ...selectRequesterFields,
    })
    .from(leaveRequests)
    .innerJoin(employees, eq(employees.id, leaveRequests.requesterId))
    .innerJoin(departments, eq(departments.id, employees.departmentId))
    .where(inArray(leaveRequests.id, ids))

  return new Map(
    rows.map((row) => [
      row.id,
      {
        requesterId: row.requesterId,
        requesterName: row.requesterName,
        requesterDepartment: row.requesterDepartment,
      },
    ]),
  )
}

const fetchOvertimeRequesterMeta = async (executor: Executor, ids: readonly string[]) => {
  if (ids.length === 0) return new Map<string, RequesterMeta>()

  const rows = await executor
    .select({
      id: overtimeRequests.id,
      ...selectRequesterFields,
    })
    .from(overtimeRequests)
    .innerJoin(employees, eq(employees.id, overtimeRequests.requesterId))
    .innerJoin(departments, eq(departments.id, employees.departmentId))
    .where(inArray(overtimeRequests.id, ids))

  return new Map(
    rows.map((row) => [
      row.id,
      {
        requesterId: row.requesterId,
        requesterName: row.requesterName,
        requesterDepartment: row.requesterDepartment,
      },
    ]),
  )
}

export const collectRequesterMeta = async (
  executor: Executor,
  rows: Array<{ requestType: RequestTypeValue; requestId: string }>,
) => {
  const map = new Map<ReturnType<typeof approvalKey>, RequesterMeta>()
  if (rows.length === 0) return map

  const unique = <T>(values: readonly T[]) => Array.from(new Set(values))

  const leaveIds = unique(
    rows.filter((row) => row.requestType === 'LEAVE').map((row) => row.requestId),
  )
  const overtimeIds = unique(
    rows.filter((row) => row.requestType === 'OVERTIME').map((row) => row.requestId),
  )

  const [leaveMeta, overtimeMeta] = await Promise.all([
    fetchLeaveRequesterMeta(executor, leaveIds),
    fetchOvertimeRequesterMeta(executor, overtimeIds),
  ])

  for (const [id, meta] of leaveMeta.entries()) {
    map.set(approvalKey('LEAVE', id), meta)
  }
  for (const [id, meta] of overtimeMeta.entries()) {
    map.set(approvalKey('OVERTIME', id), meta)
  }

  return map
}

export const fetchLeaveRequester = async (executor: Executor, id: string) => {
  const meta = await fetchLeaveRequesterMeta(executor, [id])
  return meta.get(id) ?? null
}

export const fetchOvertimeRequester = async (executor: Executor, id: string) => {
  const meta = await fetchOvertimeRequesterMeta(executor, [id])
  return meta.get(id) ?? null
}

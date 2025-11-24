import { eq, inArray, and, or, sql } from 'drizzle-orm'
import { encodeAbiParameters, getAddress, keccak256 } from 'viem'

import { db, type DB } from '../db/db'
import {
  departments,
  employees,
  leaveRequests,
  overtimeRequests,
  requestTypeEnum,
  leaveChainRequests,
  wallets,
} from '../db/schema'

export type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0]
export type Executor = DB | Transaction

export type RequestTypeValue = (typeof requestTypeEnum.enumValues)[number]

export type RequesterMeta = {
  requesterId: string
  requesterName: string | null
  requesterDepartment: string | null
  requesterWalletAddress: string | null
  onChainRequestId: string | null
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
      requesterWalletAddress: wallets.address,
      onChainRequestId: leaveChainRequests.requestId,
    })
    .from(leaveRequests)
    .innerJoin(employees, eq(employees.id, leaveRequests.requesterId))
    .innerJoin(departments, eq(departments.id, employees.departmentId))
    .leftJoin(
      wallets,
      and(
        eq(wallets.employeeId, employees.id),
        eq(wallets.isPrimary, true)
      )
    )
    .leftJoin(leaveChainRequests, eq(leaveChainRequests.leaveRequestId, leaveRequests.id))
    .where(inArray(leaveRequests.id, ids))

  return new Map(
    rows.map((row) => {
      // Calculate on-chain requestId if not in database
      // Must match LeaveMeta prepare logic: keccak256(abi.encode(string,address))
      let onChainRequestId = row.onChainRequestId
      if (!onChainRequestId && row.requesterWalletAddress) {
        const checksummedAddress = getAddress(row.requesterWalletAddress)
        onChainRequestId = keccak256(
          encodeAbiParameters(
            [
              { name: 'dbId', type: 'string' },
              { name: 'address', type: 'address' },
            ],
            [row.id, checksummedAddress],
          ),
        )
      }

      return [
        row.id,
        {
          requesterId: row.requesterId,
          requesterName: row.requesterName,
          requesterDepartment: row.requesterDepartment,
          requesterWalletAddress: row.requesterWalletAddress ?? null,
          onChainRequestId: onChainRequestId ?? null,
        },
      ]
    }),
  )
}

const fetchOvertimeRequesterMeta = async (executor: Executor, ids: readonly string[]) => {
  if (ids.length === 0) return new Map<string, RequesterMeta>()

  const rows = await executor
    .select({
      id: overtimeRequests.id,
      ...selectRequesterFields,
      requesterWalletAddress: wallets.address,
    })
    .from(overtimeRequests)
    .innerJoin(employees, eq(employees.id, overtimeRequests.requesterId))
    .innerJoin(departments, eq(departments.id, employees.departmentId))
    .leftJoin(
      wallets,
      and(
        eq(wallets.employeeId, employees.id),
        eq(wallets.isPrimary, true)
      )
    )
    .where(inArray(overtimeRequests.id, ids))

  return new Map(
    rows.map((row) => [
      row.id,
      {
        requesterId: row.requesterId,
        requesterName: row.requesterName,
        requesterDepartment: row.requesterDepartment,
        requesterWalletAddress: row.requesterWalletAddress ?? null,
        onChainRequestId: null,  // Overtime doesn't have chain requests yet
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

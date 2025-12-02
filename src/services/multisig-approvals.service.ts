import { eq, and, inArray } from 'drizzle-orm'
import { getAddress, type Address, type Hex } from 'viem'

import { db, type DB } from '../db/db'
import { employees, wallets, approverRoles, multisigApprovals, multisigRequestState, leaveRequests, type MultisigRole } from '../db/schema'
import { DomainError } from '../types/errors'
import { blockchainReader } from './blockchain-reader.service'

export type SetApproverRoleInput = {
  walletAddress: string
  role: MultisigRole
  employeeId?: string
  assignedBy?: string
}

export type GetApprovalStateInput = {
  requestId: Hex
}

export type ApprovalStateResponse = {
  requestId: Hex
  approvalCount: number
  threshold: number
  thresholdReached: boolean
  executed: boolean
  approvals: Array<{
    approverAddress: Address
    approverRole: MultisigRole
    approvedAt: Date
    onChainConfirmed: boolean
    txHash: Hex | null
  }>
}

export type RecordApprovalInput = {
  requestId: Hex
  approverAddress: Address
  approverRole: MultisigRole
  signature?: Hex
  leaveRequestId?: string
  txHash?: Hex
}

export type RecordRejectionInput = {
  requestId: Hex
  rejectorAddress: Address
  rejectorRole: MultisigRole
  reason: string
  signature?: Hex
  leaveRequestId?: string
  txHash?: Hex
}

export class MultisigApprovalsService {
  private readonly db: DB

  constructor(opts: { db?: DB } = {}) {
    this.db = opts.db ?? db
  }

  async setApproverRole(input: SetApproverRoleInput): Promise<{ id: string; walletAddress: string; role: MultisigRole }> {
    const normalizedAddress = getAddress(input.walletAddress as Address).toLowerCase()

    const existing = await this.db.query.approverRoles.findFirst({
      where: eq(approverRoles.walletAddress, normalizedAddress),
    })

    if (existing) {
      const [updated] = await this.db
        .update(approverRoles)
        .set({
          role: input.role,
          employeeId: input.employeeId ?? existing.employeeId,
          assignedBy: input.assignedBy ?? existing.assignedBy,
          updatedAt: new Date(),
        })
        .where(eq(approverRoles.id, existing.id))
        .returning()

      return {
        id: updated.id,
        walletAddress: updated.walletAddress,
        role: updated.role,
      }
    }

    const [created] = await this.db
      .insert(approverRoles)
      .values({
        walletAddress: normalizedAddress,
        role: input.role,
        employeeId: input.employeeId ?? null,
        assignedBy: input.assignedBy ?? null,
        isActive: true,
      })
      .returning()

    return {
      id: created.id,
      walletAddress: created.walletAddress,
      role: created.role,
    }
  }

  async getApproverRole(walletAddress: string): Promise<MultisigRole> {
    const normalizedAddress = getAddress(walletAddress as Address).toLowerCase()

    // Find the wallet in the wallets table
    const [wallet] = await this.db
      .select()
      .from(wallets)
      .where(eq(wallets.address, normalizedAddress))
      .limit(1)

    if (!wallet) {
      return 'NONE'
    }

    // Get the employee
    const [employee] = await this.db
      .select()
      .from(employees)
      .where(eq(employees.id, wallet.employeeId))
      .limit(1)

    if (!employee) {
      return 'NONE'
    }

    // Map employee_level to MultisigRole
    switch (employee.level) {
      case 'SUPERVISOR':
        return 'SUPERVISOR'
      case 'CHIEF':
        return 'CHIEF'
      case 'HR':
        return 'HR'
      default:
        return 'NONE'
    }
  }

  async getAllApprovers(): Promise<Array<{ id: string; walletAddress: string; role: MultisigRole; employeeId: string | null }>> {
    // Get all employees with SUPERVISOR, CHIEF, or HR level
    const approverEmployees = await this.db
      .select()
      .from(employees)
      .where(inArray(employees.level, ['SUPERVISOR', 'CHIEF', 'HR']))

    const result: Array<{ id: string; walletAddress: string; role: MultisigRole; employeeId: string | null }> = []

    for (const emp of approverEmployees) {
      // Find primary wallet for this employee
      const [primaryWallet] = await this.db
        .select()
        .from(wallets)
        .where(eq(wallets.employeeId, emp.id))
        .limit(1)

      if (!primaryWallet) continue

      let role: MultisigRole = 'NONE'
      switch (emp.level) {
        case 'SUPERVISOR':
          role = 'SUPERVISOR'
          break
        case 'CHIEF':
          role = 'CHIEF'
          break
        case 'HR':
          role = 'HR'
          break
      }

      result.push({
        id: emp.id,
        walletAddress: primaryWallet.address,
        role,
        employeeId: emp.id,
      })
    }

    return result
  }

  async recordApproval(input: RecordApprovalInput): Promise<{ id: string; requestId: string }> {
    const normalizedAddress = getAddress(input.approverAddress).toLowerCase()

    // Check if already approved
    const existing = await this.db.query.multisigApprovals.findFirst({
      where: and(
        eq(multisigApprovals.requestId, input.requestId),
        eq(multisigApprovals.approverAddress, normalizedAddress)
      ),
    })

    if (existing) {
      throw new DomainError('This approver has already approved this request', 409)
    }

    // Validate approver is not the requester (self-approval prevention)
    if (input.leaveRequestId) {
      const [leaveRequest] = await this.db
        .select({
          requesterId: leaveRequests.requesterId,
        })
        .from(leaveRequests)
        .where(eq(leaveRequests.id, input.leaveRequestId))
        .limit(1)

      if (leaveRequest) {
        // Get requester's wallet address
        const [requesterWallet] = await this.db
          .select({
            address: wallets.address,
          })
          .from(wallets)
          .where(and(
            eq(wallets.employeeId, leaveRequest.requesterId),
            eq(wallets.isPrimary, true)
          ))
          .limit(1)

        if (requesterWallet && requesterWallet.address.toLowerCase() === normalizedAddress) {
          throw new DomainError('Self-approval is not allowed', 403)
        }
      }
    }

    // Record the approval
    const [approval] = await this.db
      .insert(multisigApprovals)
      .values({
        requestId: input.requestId,
        leaveRequestId: input.leaveRequestId ?? null,
        approverAddress: normalizedAddress,
        approverRole: input.approverRole,
        signature: input.signature ?? null,
        txHash: input.txHash ?? null,
        onChainConfirmed: input.txHash ? true : false,
      })
      .returning()

    // Update request state
    const state = await this.db.query.multisigRequestState.findFirst({
      where: eq(multisigRequestState.requestId, input.requestId),
    })

    if (!state) {
      let effectiveThreshold = 3
      try {
        const onChainState = await blockchainReader.getMultisigState(input.requestId)
        if (onChainState?.threshold) {
          effectiveThreshold = onChainState.threshold
        }
      } catch {
        // ignore, fallback to default
      }
      await this.db
        .insert(multisigRequestState)
        .values({
          requestId: input.requestId,
          leaveRequestId: input.leaveRequestId ?? null,
          approvalCount: 1,
          threshold: effectiveThreshold,
          partialNotified: false,
          thresholdReached: false,
          executed: false,
        })
    } else {
      const newCount = state.approvalCount + 1
      const thresholdReached = newCount >= state.threshold

      await this.db
        .update(multisigRequestState)
        .set({
          approvalCount: newCount,
          thresholdReached,
          updatedAt: new Date(),
        })
        .where(eq(multisigRequestState.id, state.id))
    }

    return {
      id: approval.id,
      requestId: approval.requestId,
    }
  }

  async recordRejection(input: RecordRejectionInput): Promise<{ id: string; requestId: string }> {
    const normalizedAddress = getAddress(input.rejectorAddress).toLowerCase()

    // Validate reason
    if (!input.reason || input.reason.length === 0) {
      throw new DomainError('Rejection reason is required', 400)
    }
    if (input.reason.length > 500) {
      throw new DomainError('Rejection reason too long (max 500 chars)', 400)
    }

    // Check if already approved
    const existingState = await this.db.query.multisigRequestState.findFirst({
      where: eq(multisigRequestState.requestId, input.requestId),
    })

    if (existingState?.thresholdReached) {
      throw new DomainError('Cannot reject approved request', 409)
    }

    // Check if this rejector already has a record (approval or rejection)
    const existingRecord = await this.db.query.multisigApprovals.findFirst({
      where: and(
        eq(multisigApprovals.requestId, input.requestId),
        eq(multisigApprovals.approverAddress, normalizedAddress)
      ),
    })

    if (existingRecord) {
      throw new DomainError('This approver has already responded to this request', 409)
    }

    // Validate rejector is not the requester (self-rejection prevention)
    if (input.leaveRequestId) {
      const [leaveRequest] = await this.db
        .select({
          requesterId: leaveRequests.requesterId,
        })
        .from(leaveRequests)
        .where(eq(leaveRequests.id, input.leaveRequestId))
        .limit(1)

      if (leaveRequest) {
        // Get requester's wallet address
        const [requesterWallet] = await this.db
          .select({
            address: wallets.address,
          })
          .from(wallets)
          .where(and(
            eq(wallets.employeeId, leaveRequest.requesterId),
            eq(wallets.isPrimary, true)
          ))
          .limit(1)

        if (requesterWallet && requesterWallet.address.toLowerCase() === normalizedAddress) {
          throw new DomainError('Self-rejection is not allowed', 403)
        }
      }
    }

    // Record rejection in multisig_approvals table
    // Note: 'status' and 'rejectionReason' columns don't exist in database
    // Rejection is tracked via leave_requests.status='REJECTED' by event listener
    const [rejection] = await this.db
      .insert(multisigApprovals)
      .values({
        requestId: input.requestId,
        leaveRequestId: input.leaveRequestId ?? null,
        approverAddress: normalizedAddress,
        approverRole: input.rejectorRole,
        signature: input.signature ?? null,
        txHash: input.txHash ?? null,
        onChainConfirmed: input.txHash ? true : false,
      })
      .returning()

    // Update or create request state
    // Note: rejected/rejectedBy/rejectionReason/rejectedAt columns don't exist in database
    // Purpose of this record is to map requestId -> leaveRequestId for event listener
    if (!existingState) {
      let effectiveThreshold = 3
      try {
        const onChainState = await blockchainReader.getMultisigState(input.requestId)
        if (onChainState?.threshold) {
          effectiveThreshold = onChainState.threshold
        }
      } catch {
        // ignore, fallback
      }
      await this.db
        .insert(multisigRequestState)
        .values({
          requestId: input.requestId,
          leaveRequestId: input.leaveRequestId ?? null,
          approvalCount: 0,
          threshold: effectiveThreshold,
          executed: true, // Mark as executed to prevent further approvals
        })
    } else {
      // Note: rejected/rejectedBy/rejectionReason/rejectedAt columns don't exist in database
      await this.db
        .update(multisigRequestState)
        .set({
          executed: true, // Mark as executed to prevent further approvals
          updatedAt: new Date(),
        })
        .where(eq(multisigRequestState.id, existingState.id))
    }

    return {
      id: rejection.id,
      requestId: rejection.requestId,
    }
  }

  async getApprovalState(input: GetApprovalStateInput): Promise<ApprovalStateResponse> {
    // Always query blockchain first for accurate state
    try {
      const onChainState = await blockchainReader.getMultisigState(input.requestId)

      if (!onChainState) {
        // Request doesn't exist on-chain
        return {
          requestId: input.requestId,
          approvalCount: 0,
          threshold: 3,
          thresholdReached: false,
          executed: false,
          approvals: [],
        }
      }

      // Get all approver roles to check who should be listed
      let allApprovers = await this.db.query.approverRoles.findMany()

      // TEMPORARY FIX: If no approvers in DB, use hardcoded known approvers
      if (allApprovers.length === 0) {
        allApprovers = [
          {
            id: 'temp-1',
            walletAddress: '0xc2BEc38c938F8CA3C7033C746f4AA2D822354B13', // SUPERVISOR
            role: 'SUPERVISOR' as MultisigRole,
            employeeId: null,
            assignedBy: null,
            assignedAt: null,
            isActive: true,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
          {
            id: 'temp-2',
            walletAddress: '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC', // CHIEF (Account 4)
            role: 'CHIEF' as MultisigRole,
            employeeId: null,
            assignedBy: null,
            assignedAt: null,
            isActive: true,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
          {
            id: 'temp-3',
            walletAddress: '0x90F79bf6EB2c4f870365E785982E1f101E93b906', // HR (Account 5)
            role: 'HR' as MultisigRole,
            employeeId: null,
            assignedBy: null,
            assignedAt: null,
            isActive: true,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        ]
      }

      // Check each approver on-chain to see if they've approved
      const approvalsList = await Promise.all(
        allApprovers.map(async (approver) => {
          const approverAddr = getAddress(approver.walletAddress as Address)
          const isApprovedOnChain = await blockchainReader.hasApproved(input.requestId, approverAddr)

          if (!isApprovedOnChain) {
            return null // Not approved, don't include
          }

          // Find DB record for tx hash and timestamp
          const dbRecord = await this.db.query.multisigApprovals.findFirst({
            where: and(
              eq(multisigApprovals.requestId, input.requestId),
              eq(multisigApprovals.approverAddress, approver.walletAddress.toLowerCase())
            ),
          })

          // If no DB record or no txHash, query blockchain events for tx hash
          let txHash: Hex | null = (dbRecord?.txHash as Hex) ?? null
          if (!txHash) {
            txHash = await blockchainReader.getApprovalTxHash(input.requestId, approverAddr)
          }

          return {
            approverAddress: approverAddr,
            approverRole: approver.role,
            approvedAt: dbRecord?.approvedAt ?? new Date(),
            onChainConfirmed: true, // We verified on-chain
            txHash: txHash,
          }
        })
      )

      // Filter out nulls (non-approved)
      const confirmedApprovals = approvalsList.filter((a) => a !== null) as Array<{
        approverAddress: Address
        approverRole: MultisigRole
        approvedAt: Date
        onChainConfirmed: boolean
        txHash: Hex | null
      }>

      return {
        requestId: input.requestId,
        approvalCount: onChainState.approvalCount,
        threshold: onChainState.threshold ?? 3,
        thresholdReached: onChainState.thresholdReached,
        executed: onChainState.executed,
        approvals: confirmedApprovals,
      }
    } catch (error) {
      console.error('[MultisigApprovals] Failed to query blockchain:', error)

      // Fallback to DB state if blockchain query fails
      const state = await this.db.query.multisigRequestState.findFirst({
        where: eq(multisigRequestState.requestId, input.requestId),
      })

      if (!state) {
        return {
          requestId: input.requestId,
          approvalCount: 0,
          threshold: 3,
          thresholdReached: false,
          executed: false,
          approvals: [],
        }
      }

      const approvals = await this.db.query.multisigApprovals.findMany({
        where: eq(multisigApprovals.requestId, input.requestId),
      })

      return {
        requestId: input.requestId,
        approvalCount: state.approvalCount,
        threshold: state.threshold,
        thresholdReached: state.thresholdReached,
        executed: state.executed,
        approvals: approvals.map((a) => ({
          approverAddress: getAddress(a.approverAddress as Address),
          approverRole: a.approverRole,
          approvedAt: a.approvedAt ?? new Date(),
          onChainConfirmed: a.onChainConfirmed,
          txHash: (a.txHash as Hex) ?? null,
        })),
      }
    }
  }

  async markApprovalConfirmed(requestId: Hex, approverAddress: Address, txHash: Hex): Promise<void> {
    const normalizedAddress = getAddress(approverAddress).toLowerCase()

    await this.db
      .update(multisigApprovals)
      .set({
        txHash,
        onChainConfirmed: true,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(multisigApprovals.requestId, requestId),
          eq(multisigApprovals.approverAddress, normalizedAddress)
        )
      )
  }

  async markExecuted(requestId: Hex, txHash: Hex): Promise<void> {
    await this.db
      .update(multisigRequestState)
      .set({
        executed: true,
        executeTxHash: txHash,
        updatedAt: new Date(),
      })
      .where(eq(multisigRequestState.requestId, requestId))
  }
}

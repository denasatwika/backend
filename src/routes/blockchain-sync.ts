import type { AuthVariables } from '../types/hono'
import { OpenAPIHono } from '@hono/zod-openapi'
import { z } from '@hono/zod-openapi'
import { eq, and } from 'drizzle-orm'
import type { Hex } from 'viem'

import { db } from '../db/db'
import { approvals, leaveRequests } from '../db/schema'
import { blockchainReader, RequestStatus } from '../services/blockchain-reader.service'
import { DomainError } from '../types/errors'

const bytes32Schema = z.string().regex(/^0x[0-9a-fA-F]{64}$/, 'Expected 32-byte hex string')

const SyncApprovalResponse = z.object({
  approvalId: z.uuid(),
  synced: z.boolean(),
  blockchainState: z.object({
    hasApproved: z.boolean(),
    approvalCount: z.number(),
    thresholdReached: z.boolean(),
  }).nullable(),
})

const SyncRequestResponse = z.object({
  requestId: z.uuid(),
  synced: z.boolean(),
  blockchainState: z.object({
    status: z.string(),
    createdAt: z.string(),
    executedAt: z.string(),
  }).nullable(),
})

const SyncAllResponse = z.object({
  approvalsSynced: z.number(),
  requestsSynced: z.number(),
  errors: z.array(z.string()),
})

export function registerBlockchainSyncRoutes(app: OpenAPIHono<{ Variables: AuthVariables }>) {
  // Manually sync a specific approval by checking blockchain state
  app.openapi(
    {
      method: 'post',
      path: '/blockchain/sync/approval/{approvalId}',
      tags: ['Blockchain Sync'],
      request: {
        params: z.object({ approvalId: z.uuid() }),
      },
      responses: {
        200: {
          description: 'Approval synced with blockchain',
          content: { 'application/json': { schema: SyncApprovalResponse } },
        },
        404: { description: 'Approval not found' },
      },
    },
    async (c) => {
      const { approvalId } = c.req.valid('param')

      const [approval] = await db
        .select()
        .from(approvals)
        .where(eq(approvals.id, approvalId))

      if (!approval) {
        throw new DomainError('Approval not found', 404)
      }

      if (!approval.blockchainTxHash) {
        return c.json({
          approvalId,
          synced: false,
          blockchainState: null,
        })
      }

      // Get receipt to verify transaction was mined
      const receipt = await blockchainReader.getTransactionReceipt(approval.blockchainTxHash as Hex)
      if (!receipt) {
        return c.json({
          approvalId,
          synced: false,
          blockchainState: null,
        })
      }

      // Get the on-chain requestId from the leave request
      const [request] = await db
        .select()
        .from(leaveRequests)
        .where(eq(leaveRequests.id, approval.requestId))

      if (!request) {
        throw new DomainError('Associated leave request not found', 404)
      }

      // Calculate on-chain requestId (same logic as requester.ts)
      const { encodeAbiParameters, keccak256, getAddress } = await import('viem')
      const walletRow = await db.query.wallets.findFirst({
        where: (wallets, { eq, and }) => and(
          eq(wallets.employeeId, request.requesterId),
          eq(wallets.isPrimary, true)
        ),
      })

      if (!walletRow) {
        throw new DomainError('Requester wallet not found', 404)
      }

      const checksummedAddress = getAddress(walletRow.address as `0x${string}`)
      const onChainRequestId = keccak256(
        encodeAbiParameters(
          [
            { name: 'dbId', type: 'string' },
            { name: 'address', type: 'address' },
          ],
          [request.id, checksummedAddress],
        ),
      ) as Hex

      // Get multisig state from blockchain
      const multisigState = await blockchainReader.getMultisigState(onChainRequestId)

      if (!multisigState) {
        return c.json({
          approvalId,
          synced: false,
          blockchainState: null,
        })
      }

      // Update approval with blockchain confirmation
      await db
        .update(approvals)
        .set({
          blockchainConfirmedAt: new Date(),
          blockchainSynced: true,
          status: multisigState.thresholdReached ? 'APPROVED' : 'PENDING',
          updatedAt: new Date(),
        })
        .where(eq(approvals.id, approvalId))

      return c.json({
        approvalId,
        synced: true,
        blockchainState: {
          hasApproved: true,
          approvalCount: multisigState.approvalCount,
          thresholdReached: multisigState.thresholdReached,
        },
      })
    },
  )

  // Manually sync a specific leave request by checking blockchain state
  app.openapi(
    {
      method: 'post',
      path: '/blockchain/sync/request/{requestId}',
      tags: ['Blockchain Sync'],
      request: {
        params: z.object({ requestId: z.uuid() }),
      },
      responses: {
        200: {
          description: 'Request synced with blockchain',
          content: { 'application/json': { schema: SyncRequestResponse } },
        },
        404: { description: 'Request not found' },
      },
    },
    async (c) => {
      const { requestId } = c.req.valid('param')

      const [request] = await db
        .select()
        .from(leaveRequests)
        .where(eq(leaveRequests.id, requestId))

      if (!request) {
        throw new DomainError('Leave request not found', 404)
      }

      if (!request.blockchainTxHash) {
        return c.json({
          requestId,
          synced: false,
          blockchainState: null,
        })
      }

      // Get receipt to verify transaction was mined
      const receipt = await blockchainReader.getTransactionReceipt(request.blockchainTxHash as Hex)
      if (!receipt) {
        return c.json({
          requestId,
          synced: false,
          blockchainState: null,
        })
      }

      // Calculate on-chain requestId
      const { encodeAbiParameters, keccak256, getAddress } = await import('viem')
      const walletRow = await db.query.wallets.findFirst({
        where: (wallets, { eq, and }) => and(
          eq(wallets.employeeId, request.requesterId),
          eq(wallets.isPrimary, true)
        ),
      })

      if (!walletRow) {
        throw new DomainError('Requester wallet not found', 404)
      }

      const checksummedAddress = getAddress(walletRow.address as `0x${string}`)
      const onChainRequestId = keccak256(
        encodeAbiParameters(
          [
            { name: 'dbId', type: 'string' },
            { name: 'address', type: 'address' },
          ],
          [request.id, checksummedAddress],
        ),
      ) as Hex

      // Get leave request state from blockchain
      const blockchainState = await blockchainReader.getLeaveRequest(onChainRequestId)

      if (!blockchainState) {
        return c.json({
          requestId,
          synced: false,
          blockchainState: null,
        })
      }

      const statusString = blockchainReader.statusToString(blockchainState.status)

      // Update request with blockchain state
      await db
        .update(leaveRequests)
        .set({
          blockchainStatus: statusString,
          status: blockchainState.status >= RequestStatus.APPROVED ? 'APPROVED' : 'PENDING',
          updatedAt: new Date(),
        })
        .where(eq(leaveRequests.id, requestId))

      return c.json({
        requestId,
        synced: true,
        blockchainState: {
          status: statusString,
          createdAt: new Date(Number(blockchainState.createdAt) * 1000).toISOString(),
          executedAt: blockchainState.executedAt > 0
            ? new Date(Number(blockchainState.executedAt) * 1000).toISOString()
            : 'Not executed',
        },
      })
    },
  )

  // Sync all unsynced approvals and requests
  app.openapi(
    {
      method: 'post',
      path: '/blockchain/sync/all-unsynced',
      tags: ['Blockchain Sync'],
      responses: {
        200: {
          description: 'All unsynced records processed',
          content: { 'application/json': { schema: SyncAllResponse } },
        },
      },
    },
    async (c) => {
      const errors: string[] = []
      let approvalsSynced = 0
      let requestsSynced = 0

      // Sync all unsynced approvals with blockchain tx hash
      const unsyncedApprovals = await db
        .select()
        .from(approvals)
        .where(
          and(
            eq(approvals.blockchainSynced, false),
          )
        )

      for (const approval of unsyncedApprovals) {
        if (!approval.blockchainTxHash) continue

        try {
          const receipt = await blockchainReader.getTransactionReceipt(approval.blockchainTxHash as Hex)
          if (receipt) {
            await db
              .update(approvals)
              .set({
                blockchainConfirmedAt: new Date(),
                blockchainSynced: true,
                updatedAt: new Date(),
              })
              .where(eq(approvals.id, approval.id))

            approvalsSynced++
          }
        } catch (error) {
          errors.push(`Approval ${approval.id}: ${error instanceof Error ? error.message : 'Unknown error'}`)
        }
      }

      // Sync all leave requests with blockchain tx hash but no blockchain status
      const unsyncedRequests = await db
        .select()
        .from(leaveRequests)
        .where(eq(leaveRequests.blockchainStatus, null as any))

      for (const request of unsyncedRequests) {
        if (!request.blockchainTxHash) continue

        try {
          const receipt = await blockchainReader.getTransactionReceipt(request.blockchainTxHash as Hex)
          if (!receipt) continue

          // Calculate on-chain requestId
          const { encodeAbiParameters, keccak256, getAddress } = await import('viem')
          const walletRow = await db.query.wallets.findFirst({
            where: (wallets, { eq, and }) => and(
              eq(wallets.employeeId, request.requesterId),
              eq(wallets.isPrimary, true)
            ),
          })

          if (!walletRow) {
            errors.push(`Request ${request.id}: Wallet not found`)
            continue
          }

          const checksummedAddress = getAddress(walletRow.address as `0x${string}`)
          const onChainRequestId = keccak256(
            encodeAbiParameters(
              [
                { name: 'dbId', type: 'string' },
                { name: 'address', type: 'address' },
              ],
              [request.id, checksummedAddress],
            ),
          ) as Hex

          const blockchainState = await blockchainReader.getLeaveRequest(onChainRequestId)
          if (!blockchainState) continue

          const statusString = blockchainReader.statusToString(blockchainState.status)

          await db
            .update(leaveRequests)
            .set({
              blockchainStatus: statusString,
              status: blockchainState.status >= RequestStatus.APPROVED ? 'APPROVED' : 'PENDING',
              updatedAt: new Date(),
            })
            .where(eq(leaveRequests.id, request.id))

          requestsSynced++
        } catch (error) {
          errors.push(`Request ${request.id}: ${error instanceof Error ? error.message : 'Unknown error'}`)
        }
      }

      return c.json({
        approvalsSynced,
        requestsSynced,
        errors,
      })
    },
  )
}

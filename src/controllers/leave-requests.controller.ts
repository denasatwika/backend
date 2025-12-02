import { z } from '@hono/zod-openapi'

import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { leaveTypeEnum, requestStatusEnum, employeeLevelEnum, leaveChainRequestStatusEnum } from '../db/schema'
import { RequestAttachmentResponse } from '../lib/attachment-utils'
import { ApprovalError } from '../lib/approval'
import { DomainError } from '../types/errors'
import {
  LeaveRequestService,
  type LeaveRequestView,
  type LeaveRequestDecisionResult,
} from '../services/leave-request.service'
import { MetaTransactionService } from '../services/meta-transaction.service'
import { getEnv } from '../config/env'
import { keccak256, encodeAbiParameters, getAddress, createPublicClient, http, toHex, type Address, type Hex } from 'viem'
import { encodeCreateRequest, leaveTypeToNumber, encodeInitializeRequest } from '../lib/chain/encode'
import { getChainConfig } from '../config/chain'
import { planApprovals } from '../lib/approval'
import { db } from '../db/db'
import { leaveRequests, wallets, leaveChainRequests } from '../db/schema'
import { eq, and, isNull, desc, sql } from 'drizzle-orm'

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const bigintLike = z.union([z.string(), z.number(), z.bigint()])
const bytes32Schema = z.string().regex(/^0x[0-9a-fA-F]{64}$/, 'Expected 32-byte hex string')
const addressSchema = z.string().regex(/^0x[0-9a-fA-F]{40}$/, 'Expected address with 0x prefix')
const hexSchema = z.string().regex(/^0x[0-9a-fA-F]*$/, 'Expected hex string with 0x prefix')

export const LeaveTypeSchema = z.enum(leaveTypeEnum.enumValues)
export const RequestStatusSchema = z.enum(requestStatusEnum.enumValues)
export const EmployeeLevelSchema = z.enum(employeeLevelEnum.enumValues)
export const ApprovalPresentationStatusSchema = z.enum(['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'BLOCKED'])

export const LeaveAttachmentSchema = RequestAttachmentResponse

export const LeaveApprovalSchema = z.object({
  id: z.string().uuid(),
  leaveRequestId: z.string().uuid(),
  approverId: z.string().uuid(),
  approverLevel: EmployeeLevelSchema,
  stage: z.number().int().positive(),
  status: ApprovalPresentationStatusSchema,
  comments: z.string().nullable(),
  commentsHash: z.string().nullable(),
  signature: z.string().nullable(),
  signatureR: z.string().nullable(),
  signatureS: z.string().nullable(),
  signatureV: z.number().int().nullable(),
  signedAt: z.string().datetime().nullable(),
  decidedAt: z.string().datetime().nullable(),
  requesterId: z.string().uuid().nullable(),
  requesterName: z.string().nullable(),
  requesterDepartment: z.string().nullable(),
})

export const LeaveCreateSchema = z
  .object({
    requesterId: z.string().uuid(),
    leaveType: LeaveTypeSchema,
    leaveStartDate: z.string().regex(ISO_DATE),
    leaveEndDate: z.string().regex(ISO_DATE),
    leaveDays: z.number().int().positive(),
    leaveReason: z.string().max(2000),
    notes: z.string().max(2000).optional(),
    attachmentIds: z.array(z.string().uuid()).max(5).optional(),
  })
  .openapi('LeaveRequestCreate')

export const LeaveDecisionSchema = z
  .object({
    actorId: z.string().uuid(),
    comments: z.string().max(2000).optional(),
  })
  .openapi('LeaveDecision')

export const LeaveResponseSchema = z
  .object({
    id: z.string().uuid(),
    requesterId: z.string().uuid(),
    requesterName: z.string().nullable(),
    requesterDepartment: z.string().nullable(),
    requesterWalletAddress: z.string().nullable(),
    onChainRequestId: z.string().nullable(),
    type: z.literal('LEAVE'),
    status: RequestStatusSchema,
    leaveType: LeaveTypeSchema,
    leaveStartDate: z.string().regex(ISO_DATE),
    leaveEndDate: z.string().regex(ISO_DATE),
    leaveDays: z.number(),
    leaveReason: z.string(),
    notes: z.string().nullable(),
    attachments: LeaveAttachmentSchema.array(),
    createdAt: z.string().datetime().nullable(),
    updatedAt: z.string().datetime().nullable(),
    approvals: LeaveApprovalSchema.array(),
  })
  .openapi('LeaveRequest')

export const LeaveDecisionResponseSchema = z.object({
  id: z.string().uuid(),
  status: RequestStatusSchema,
  approvals: LeaveApprovalSchema.array(),
})

export const LeaveMetaPrepareSchema = z.object({
  leaveRequestId: z.string().uuid(),
})

const TypedDataFieldSchema = z.object({
  name: z.string(),
  type: z.string(),
})

const TypedDataDomainSchema = z.object({
  name: z.string(),
  version: z.string(),
  chainId: z.number().int(),
  verifyingContract: addressSchema,
})

const ForwardRequestMessageSchema = z.object({
  from: addressSchema,
  to: addressSchema,
  value: z.string(),
  gas: z.string(),
  nonce: z.string(),
  deadline: z.string(),
  dataHash: bytes32Schema,
})

const SerializedForwardRequestSchema = z.object({
  from: addressSchema,
  to: addressSchema,
  value: z.string(),
  gas: z.string(),
  nonce: z.string(),
  deadline: z.string(),
  data: hexSchema,
})

export const LeaveMetaPrepareResponseSchema = z.object({
  domain: TypedDataDomainSchema,
  types: z.object({
    ForwardRequest: z.array(TypedDataFieldSchema).nonempty(),
  }),
  primaryType: z.literal('ForwardRequest'),
  message: ForwardRequestMessageSchema,
  request: SerializedForwardRequestSchema,
})

export const LeaveMetaSubmitRequestSchema = z.object({
  request: SerializedForwardRequestSchema,
  signature: hexSchema,
})

export const LeaveMetaSubmitResponseSchema = z.object({
  txHash: hexSchema,
})

// Helper function to calculate docHash from leave request data
function calculateDocHash(params: {
  leaveType: string
  startDate: string
  endDate: string
  leaveDays: number
  reason: string
}): Hex {
  // Serialize the leave data consistently
  const serialized = encodeAbiParameters(
    [
      { name: 'leaveType', type: 'string' },
      { name: 'startDate', type: 'string' },
      { name: 'endDate', type: 'string' },
      { name: 'leaveDays', type: 'uint256' },
      { name: 'reason', type: 'string' },
    ],
    [params.leaveType, params.startDate, params.endDate, BigInt(params.leaveDays), params.reason]
  )
  return keccak256(serialized)
}

export class LeaveRequestsController {
  private readonly metaService: MetaTransactionService

  constructor(private readonly service = new LeaveRequestService(), metaService?: MetaTransactionService) {
    this.metaService = metaService ?? new MetaTransactionService()
  }

  list = async (c: any) => {
    const filters = (c.req as any).valid('query') as {
      status?: z.infer<typeof RequestStatusSchema>
      leaveType?: z.infer<typeof LeaveTypeSchema>
      requesterId?: string
    }
    const leaves = await this.service.list(filters)
    return c.json(leaves)
  }

  create = async (c: any) => {
    const payload = (c.req as any).valid('json') as z.infer<typeof LeaveCreateSchema>
    try {
      const created = await this.service.create(payload)
      return c.json(created, { status: 201 })
    } catch (error) {
      throw this.normalizeError(error)
    }
  }

  approve = async (c: any) => {
    const { id } = (c.req as any).valid('param')
    const payload = (c.req as any).valid('json') as z.infer<typeof LeaveDecisionSchema>
    try {
      const result = await this.service.approve(id, payload.actorId, payload.comments)
      return c.json(this.ensureDecisionShape(result))
    } catch (error) {
      throw this.normalizeError(error)
    }
  }

  reject = async (c: any) => {
    const { id } = (c.req as any).valid('param')
    const payload = (c.req as any).valid('json') as z.infer<typeof LeaveDecisionSchema>
    try {
      const result = await this.service.reject(id, payload.actorId, payload.comments)
      return c.json(this.ensureDecisionShape(result))
    } catch (error) {
      throw this.normalizeError(error)
    }
  }

  getById = async (c: any) => {
    const { id } = (c.req as any).valid('param')
    const leave = await this.service.getById(id)
    if (!leave) {
      throw new DomainError('Leave request not found', 404)
    }
    return c.json(leave)
  }

  getByRequester = async (c: any) => {
    const { userId } = (c.req as any).valid('param')
    const leave = await this.service.getLatestByRequester(userId)
    if (!leave) {
      throw new DomainError('This user does not have any Leave Request', 404)
    }
    return c.json(leave)
  }

  prepareMeta = async (c: any) => {
    const payload =
      (c.req as any).valid?.('json') ?? LeaveMetaPrepareSchema.parse(await c.req.json())

    // 1. Fetch leave request from DB
    const leaveRequest = await db.query.leaveRequests.findFirst({
      where: eq(leaveRequests.id, payload.leaveRequestId),
    })

    if (!leaveRequest) {
      throw new DomainError('Leave request not found', 404)
    }

    // Get requester's wallet address
    const wallet = await db.query.wallets.findFirst({
      where: (wallets, { eq }) => eq(wallets.employeeId, leaveRequest.requesterId),
    })

    if (!wallet || !wallet.address) {
      throw new DomainError('Requester wallet not found', 400)
    }

    const requesterAddress = getAddress(wallet.address as Address)

    // 2. Calculate onChainRequestId = keccak256(dbId:checksummedAddress)
    const onChainRequestId = keccak256(
      encodeAbiParameters(
        [{ name: 'dbId', type: 'string' }, { name: 'address', type: 'address' }],
        [leaveRequest.id, requesterAddress]
      )
    ) as Hex

    // 3. Calculate docHash from leave data
    const docHash = calculateDocHash({
      leaveType: leaveRequest.leaveType,
      startDate: leaveRequest.leaveStartDate.toString(),
      endDate: leaveRequest.leaveEndDate.toString(),
      leaveDays: leaveRequest.leaveDays,
      reason: leaveRequest.leaveReason,
    })

    // 4. Encode LeaveCore.createRequest() calldata
    const calldata = encodeCreateRequest({
      requestId: onChainRequestId,
      docHash,
      leaveType: leaveTypeToNumber(leaveRequest.leaveType),
      leaveDays: leaveRequest.leaveDays,
    })

    const env = getEnv()
    if (!env.LEAVE_CORE_ADDRESS) {
      throw new DomainError('LEAVE_CORE_ADDRESS not configured', 500)
    }

    // 5. Call MetaTransactionService.prepare()
    const metaData = await this.metaService.prepare({
      from: requesterAddress,
      to: env.LEAVE_CORE_ADDRESS,
      data: calldata,
    })

    console.log('[leave-meta:prepare] onChainRequestId:', onChainRequestId)
    console.log('[leave-meta:prepare] docHash:', docHash)
    console.log('[leave-meta:prepare] LeaveCore address:', env.LEAVE_CORE_ADDRESS)

    // 6. Return ForwardRequest typed data for wallet signing
    return c.json(LeaveMetaPrepareResponseSchema.parse(metaData))
  }

  submitMeta = async (c: any) => {
    const payload =
      (c.req as any).valid?.('json') ?? LeaveMetaSubmitRequestSchema.parse(await c.req.json())

    try {
      // Submit the meta-transaction via GaslessForwarder
      const { txHash } = await this.metaService.submit({
        request: payload.request,
        signature: payload.signature,
      })

      console.log('[leave-meta:submit] Transaction submitted:', txHash)

      // If this is a CREATE request transaction (target is LeaveCore), save requestId to DB
      const env = getEnv()
      if (env.LEAVE_CORE_ADDRESS && payload.request.to.toLowerCase() === env.LEAVE_CORE_ADDRESS.toLowerCase()) {
        // This is a CREATE request transaction, extract requestId from event and save to DB
        try {
          const requesterAddress = getAddress(payload.request.from as Address)

          // Find the leave request for this user
          const wallet = await db.query.wallets.findFirst({
            where: (wallets, { sql }) =>
              sql`lower(${wallets.address}) = lower(${requesterAddress})`,
          })

          if (wallet) {
            const recentLeave = await db.query.leaveRequests.findFirst({
              where: (leaves, { and, isNull }) =>
                and(
                  eq(leaves.requesterId, wallet.employeeId),
                  isNull(leaves.blockchainTxHash)
                ),
              orderBy: (leaves, { desc }) => [desc(leaves.createdAt)],
            })

            if (recentLeave) {
              // Update leave request with transaction hash
              await db
                .update(leaveRequests)
                .set({
                  blockchainTxHash: txHash,
                  updatedAt: new Date(),
                })
                .where(eq(leaveRequests.id, recentLeave.id))

              console.log('[leave-meta:submit] Updated leave request with txHash:', txHash)

              // Wait for transaction and extract requestId from event
              const chainConfig = getChainConfig()
              const publicClient = createPublicClient({
                transport: http(chainConfig.rpcUrl),
              })

              const receipt = await publicClient.waitForTransactionReceipt({
                hash: txHash as Hex,
                timeout: 30_000,
              })

              // Parse RequestCreated event: RequestCreated(bytes32 indexed requestId, address indexed requester)
              const requestCreatedTopic = keccak256(toHex('RequestCreated(bytes32,address)'))
              const requestCreatedLog = receipt.logs.find(
                (log) =>
                  log.address.toLowerCase() === env.LEAVE_CORE_ADDRESS!.toLowerCase() &&
                  log.topics[0] === requestCreatedTopic
              )

              if (requestCreatedLog && requestCreatedLog.topics[1]) {
                const onChainRequestId = requestCreatedLog.topics[1] as Hex

                // Save to leave_chain_requests table
                await db.insert(leaveChainRequests).values({
                  leaveRequestId: recentLeave.id,
                  requestId: onChainRequestId,
                  requesterAddress: requesterAddress,
                  leaveType: recentLeave.leaveType,
                  startDate: Math.floor(new Date(recentLeave.leaveStartDate).getTime() / 1000),
                  endDate: Math.floor(new Date(recentLeave.leaveEndDate).getTime() / 1000),
                  leaveDays: recentLeave.leaveDays,
                  reason: recentLeave.leaveReason,
                  docHash: calculateDocHash({
                    leaveType: recentLeave.leaveType,
                    startDate: recentLeave.leaveStartDate.toString(),
                    endDate: recentLeave.leaveEndDate.toString(),
                    leaveDays: recentLeave.leaveDays,
                    reason: recentLeave.leaveReason,
                  }),
                  nonce: '0x0000000000000000000000000000000000000000000000000000000000000000',
                  deadline: Math.floor(Date.now() / 1000) + 86400,
                  status: 'CONFIRMED',
                  txHash: txHash,
                  expiresAt: new Date(Date.now() + 86400000),
                  confirmedAt: new Date(),
                })

                console.log('[leave-meta:submit] Saved onChainRequestId:', onChainRequestId, 'for leave:', recentLeave.id)

                // Initialize dynamic threshold on CompanyMultisig
                try {
                  // Plan approval chain to determine threshold
                  const approvalChain = await planApprovals(db, { requesterId: recentLeave.requesterId })
                  const threshold = approvalChain.length

                  console.log('[leave-meta:submit] Initializing threshold:', threshold, 'for requestId:', onChainRequestId)

                  // Encode initializeRequest() call
                  const initData = encodeInitializeRequest({
                    requestId: onChainRequestId,
                    threshold,
                  })

                  // Submit threshold initialization via meta-transaction
                  // The relayer will call CompanyMultisig.initializeRequest() as owner
                  const initResult = await this.metaService.submit({
                    request: {
                      from: getAddress(env.RELAYER_ADDRESS as Address),
                      to: getAddress(env.COMPANY_MULTISIG_ADDRESS as Address),
                      value: 0n,
                      gas: 100000n,
                      nonce: 0n, // Will be set by forwarder
                      deadline: BigInt(Math.floor(Date.now() / 1000) + 3600),
                      data: initData as Hex,
                    },
                    signature: '0x' as Hex, // Owner can submit without signature verification
                  })

                  console.log('[leave-meta:submit] Threshold initialized, txHash:', initResult.txHash)
                } catch (initErr) {
                  console.error('[leave-meta:submit] Failed to initialize threshold:', initErr)
                  // Don't throw - threshold can still be set later manually
                }
              }
            }
          }
        } catch (err) {
          console.error('[leave-meta:submit] Failed to save onChainRequestId:', err)
          // Don't fail the whole request, just log the error
        }
      }

      // Return transaction hash
      return c.json(LeaveMetaSubmitResponseSchema.parse({ txHash }))
    } catch (error) {
      console.error('[leave-meta:submit] Failed:', error)
      throw this.normalizeError(error)
    }
  }

  private ensureDecisionShape(result: LeaveRequestDecisionResult) {
    return {
      id: result.id,
      status: result.status,
      approvals: result.approvals,
    } as LeaveRequestDecisionResult
  }

  private normalizeError(error: unknown): Error {
    if (error instanceof DomainError) {
      return error
    }
    if (error instanceof ApprovalError) {
      return new DomainError(error.message, this.toStatusCode(error.status))
    }
    if (error instanceof Error) {
      return new DomainError(error.message, 400)
    }
    return new DomainError('Unexpected error', 500)
  }

  private toStatusCode(status?: number): ContentfulStatusCode {
    const fallback = 400 as ContentfulStatusCode
    if (typeof status !== 'number') {
      return fallback
    }
    const normalized = Math.trunc(status)
    if (normalized < 200 || normalized > 599) {
      return fallback
    }
    return normalized as ContentfulStatusCode
  }
}

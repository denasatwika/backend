import type { AuthVariables } from '../types/hono'
import { OpenAPIHono } from '@hono/zod-openapi'
import { z } from '@hono/zod-openapi'
import { and, eq, type SQL } from 'drizzle-orm'

import { db } from '../db/db'
import {
  approvals,
  employees,
  leaveRequests,
  overtimeRequests,
  requestStatusEnum,
  requestTypeEnum,
  wallets,
} from '../db/schema'
import { presentApprovalStatus } from '../lib/approval'
import {
  decisionDomain,
  decisionTypes,
  hashComments,
  issueApprovalChallenge,
  verifyApprovalSignature,
} from '../lib/approval-signature'
import { approvalKey, collectRequesterMeta, type RequesterMeta } from '../lib/requester'
import { MetaTransactionService } from '../services/meta-transaction.service'
import {
  MetaPrepareResponseSchema,
  MetaSubmitRequestSchema,
  MetaSubmitResponseSchema,
} from '../controllers/meta.controller'
import { getChainConfig } from '../config/chain'
import { DomainError } from '../types/errors'
import { encodeCollectApproval } from '../lib/chain/encode'

const RequestStatus = z.enum(requestStatusEnum.enumValues)
const ApprovalStatus = z.enum([...requestStatusEnum.enumValues, 'BLOCKED'] as const)
const RequestType = z.enum(requestTypeEnum.enumValues)
type RequestTypeValue = (typeof requestTypeEnum.enumValues)[number]

const ApprovalResponse = z.object({
  id: z.uuid(),
  requestId: z.uuid(),
  requestType: RequestType,
  approverId: z.uuid(),
  approverLevel: z.string(),
  stage: z.number().int(),
  status: ApprovalStatus,
  comments: z.string().nullable(),
  commentsHash: z.string().nullable(),
  signature: z.string().nullable(),
  signatureR: z.string().nullable(),
  signatureS: z.string().nullable(),
  signatureV: z.number().int().nullable(),
  signedAt: z.iso.datetime().nullable(),
  decidedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime().nullable(),
  requesterId: z.uuid().nullable(),
  requesterName: z.string().nullable(),
  requesterDepartment: z.string().nullable(),
  requesterWalletAddress: z.string().nullable(),
  onChainRequestId: z.string().nullable(),
  blockchainTxHash: z.string().nullable(),
})

const hexString = z.string().regex(/^0x[0-9a-fA-F]+$/)
const bytes32Schema = z
  .string()
  .regex(/^0x[0-9a-fA-F]{64}$/, 'Expected 32-byte hex string with 0x prefix')

const approvalRoleValues = ['SUPERVISOR', 'CHIEF', 'HR'] as const
const ApprovalRoleSchema = z.enum(approvalRoleValues)
type ApprovalRole = (typeof approvalRoleValues)[number]

const approvalRoleId: Record<ApprovalRole, number> = {
  SUPERVISOR: 1,
  CHIEF: 2,
  HR: 3,
}

const ApprovalListQuery = z.object({
  approverId: z.uuid().optional(),
  status: ApprovalStatus.optional(),
  requestId: z.uuid().optional(),
  requestType: RequestType.optional(),
})

const TypedDataDomainSchema = z.object({
  name: z.string(),
  version: z.string(),
  chainId: z.number().int(),
  verifyingContract: z.string(),
})

const TypedDataTypeEntry = z.object({
  name: z.string(),
  type: z.string(),
})

const TypedDataSchema = z.record(z.string(), TypedDataTypeEntry.array())

const DecisionMessageSchema = z.object({
  approvalId: z.string(),
  requestType: RequestType,
  decision: z.string(),
  commentsHash: hexString,
  signer: z.string(),
  issuedAt: z.number().int(),
  expiresAt: z.number().int(),
  nonce: hexString,
})

const ApprovalChallengeResponse = z.object({
  approvalId: z.uuid(),
  approverId: z.uuid(),
  requestType: RequestType,
  walletAddress: z.string(),
  domain: TypedDataDomainSchema,
  types: TypedDataSchema,
  message: DecisionMessageSchema,
  nonce: hexString,
  issuedAt: z.number().int(),
  expiresAt: z.number().int(),
})

const ApprovalDecisionRequest = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
  comments: z.string().max(2000).optional(),
  signature: z.string().regex(/^0x[a-fA-F0-9]{130}$/),
  nonce: hexString,
})

const addressSchema = z.string().regex(/^0x[0-9a-fA-F]{40}$/, 'Expected address with 0x prefix')
const bigintLike = z.union([z.string(), z.number(), z.bigint()])

const ApprovalMetaPrepareSchema = z.object({
  approver: addressSchema,
  requestId: bytes32Schema,
  role: ApprovalRoleSchema,
  multisigAddress: addressSchema.optional(),
  gasLimit: bigintLike.optional(),
  deadline: bigintLike.optional(),
})

const ApprovalMetaSubmitSchema = MetaSubmitRequestSchema.extend({
  approvalId: z.uuid().optional(),
})

const asDateTimeString = (value: Date | string | null | undefined) => {
  if (!value) return null
  if (value instanceof Date) return value.toISOString()
  return value
}

type ApprovalResponseType = z.infer<typeof ApprovalResponse>
type ApprovalDbStatus = (typeof requestStatusEnum.enumValues)[number]
type ApprovalRow = typeof approvals.$inferSelect

const mapApproval = (row: ApprovalRow, meta?: RequesterMeta): ApprovalResponseType => ({
  id: row.id,
  requestId: row.requestId,
  requestType: row.requestType,
  approverId: row.approverId,
  approverLevel: row.approverLevel,
  stage: row.stage,
  status: presentApprovalStatus(row.status) as ApprovalResponseType['status'],
  comments: row.comments,
  commentsHash: row.commentsHash ?? null,
  signature: row.signature ?? null,
  signatureR: row.signatureR ?? null,
  signatureS: row.signatureS ?? null,
  signatureV: row.signatureV ?? null,
  signedAt: asDateTimeString(row.signedAt),
  decidedAt: asDateTimeString(row.decidedAt),
  createdAt: asDateTimeString(row.createdAt),
  requesterId: meta?.requesterId ?? null,
  requesterName: meta?.requesterName ?? null,
  requesterDepartment: meta?.requesterDepartment ?? null,
  requesterWalletAddress: meta?.requesterWalletAddress ?? null,
  onChainRequestId: meta?.onChainRequestId ?? null,
  blockchainTxHash: row.blockchainTxHash ?? null,
})

const resolveRequestStatus = async (requestType: RequestTypeValue, requestId: string) => {
  const approvalRows = await db
    .select()
    .from(approvals)
    .where(and(eq(approvals.requestType, requestType), eq(approvals.requestId, requestId)))
  if (approvalRows.length === 0) return 'PENDING' as const

  if (approvalRows.some((row) => row.status === 'REJECTED')) return 'REJECTED' as const

  const effectiveRows = approvalRows.filter((row) => row.status !== 'CANCELLED')
  if (effectiveRows.length > 0 && effectiveRows.every((row) => row.status === 'APPROVED')) return 'APPROVED' as const

  return 'PENDING' as const
}

const syncRequestStatus = async (requestType: RequestTypeValue, requestId: string) => {
  const nextStatus = await resolveRequestStatus(requestType, requestId)

  if (requestType === 'OVERTIME') {
    const [current] = await db
      .select({ status: overtimeRequests.status })
      .from(overtimeRequests)
      .where(eq(overtimeRequests.id, requestId))
    if (!current || current.status === nextStatus) return

    await db
      .update(overtimeRequests)
      .set({ status: nextStatus, updatedAt: new Date() })
      .where(eq(overtimeRequests.id, requestId))
    return
  }

  const [current] = await db
    .select({ status: leaveRequests.status })
    .from(leaveRequests)
    .where(eq(leaveRequests.id, requestId))
  if (!current || current.status === nextStatus) return

  await db
    .update(leaveRequests)
    .set({ status: nextStatus, updatedAt: new Date() })
    .where(eq(leaveRequests.id, requestId))
}

export function registerApprovalRoutes(app: OpenAPIHono<{ Variables: AuthVariables }>) {
  const metaService = new MetaTransactionService()
  const chainConfig = getChainConfig()

  // Lists approvals for dashboards or approver inbox filters.
  app.openapi(
    {
      method: 'get',
      path: '/approvals',
      tags: ['Approvals'],
      request: { query: ApprovalListQuery },
      responses: {
        200: {
          description: 'Approvals list',
          content: { 'application/json': { schema: ApprovalResponse.array() } },
        },
      },
    },
    async (c) => {
      const filters = c.req.valid('query')

      const conditions: SQL<unknown>[] = []
      if (filters.approverId) conditions.push(eq(approvals.approverId, filters.approverId))
      if (filters.status) {
        const statusValue: ApprovalDbStatus = filters.status === 'BLOCKED' ? 'CANCELLED' : filters.status
        conditions.push(eq(approvals.status, statusValue))
      }
      if (filters.requestId) conditions.push(eq(approvals.requestId, filters.requestId))
      if (filters.requestType) conditions.push(eq(approvals.requestType, filters.requestType))

      const predicate =
        conditions.length === 0 ? undefined : conditions.length === 1 ? conditions[0] : and(...conditions)

      const rows = predicate
        ? await db.select().from(approvals).where(predicate).orderBy(approvals.stage, approvals.createdAt)
        : await db.select().from(approvals).orderBy(approvals.stage, approvals.createdAt)

      const requesterMeta = await collectRequesterMeta(
        db,
        rows.map((row) => ({ requestType: row.requestType, requestId: row.requestId })),
      )

      return c.json(
        rows.map((row) => mapApproval(row, requesterMeta.get(approvalKey(row.requestType, row.requestId)))),
      )
    },
  )

  app.openapi(
    {
      method: 'get',
      path: '/approvals/{id}/challenge',
      tags: ['Approvals'],
      request: {
        params: z.object({ id: z.uuid() }),
      },
      responses: {
        200: {
          description: 'Challenge issued',
          content: { 'application/json': { schema: ApprovalChallengeResponse } },
        },
        403: { description: 'Forbidden' },
        404: { description: 'Not found' },
        409: { description: 'Approval not pending or wallet missing' },
      },
    },
    async (c) => {
      const { id } = c.req.valid('param')

      const [existing] = await db.select().from(approvals).where(eq(approvals.id, id))
      if (!existing) return c.json({ error: 'Approval not found' }, 404)
      if (existing.status !== 'PENDING') return c.json({ error: 'Approval not pending' }, 409)

      const [approver] = await db
        .select({
          id: employees.id,
          isActive: employees.isActive,
          role: employees.role,
        })
        .from(employees)
        .where(eq(employees.id, existing.approverId))

      if (!approver) return c.json({ error: 'Approver not found' }, 404)
      if (!approver.isActive) return c.json({ error: 'Approver inactive' }, 403)
      if (approver.role !== 'APPROVER' && approver.role !== 'ADMIN') {
        return c.json({ error: 'Approver not permitted' }, 403)
      }

      const [primaryWallet] = await db
        .select({ address: wallets.address })
        .from(wallets)
        .where(
          and(
            eq(wallets.employeeId, existing.approverId),
            eq(wallets.isPrimary, true),
            eq(wallets.isVerified, true),
          ),
        )
        .limit(1)

      if (!primaryWallet) {
        return c.json({ error: 'Approver primary verified wallet not found' }, 409)
      }

      const walletAddress = primaryWallet.address.toLowerCase()

      try {
        const challenge = await issueApprovalChallenge(db, {
          walletAddress,
          approvalId: existing.id,
          requestType: existing.requestType,
        })

        return c.json(
          ApprovalChallengeResponse.parse({
            approvalId: existing.id,
            approverId: existing.approverId,
            requestType: existing.requestType,
            walletAddress,
            domain: decisionDomain,
            types: decisionTypes,
            message: {
              ...challenge.message,
              issuedAt: Number(challenge.message.issuedAt),
              expiresAt: Number(challenge.message.expiresAt),
            },
            nonce: challenge.nonce,
            issuedAt: challenge.issuedAt,
            expiresAt: challenge.expiresAt,
          }),
        )
      } catch (error) {
        if (error instanceof Error) {
          return c.json({ error: error.message }, 500)
        }
        return c.json({ error: 'Unable to issue challenge' }, 500)
      }
    },
  )

  // Records an approver decision and syncs the parent request status.
  app.openapi(
    {
      method: 'patch',
      path: '/approvals/{id}',
      tags: ['Approvals'],
      request: {
        params: z.object({ id: z.uuid() }),
        body: { required: true, content: { 'application/json': { schema: ApprovalDecisionRequest } } },
      },
      responses: {
        200: { description: 'Approval updated', content: { 'application/json': { schema: ApprovalResponse } } },
        404: { description: 'Approval not found' },
        403: { description: 'Forbidden' },
        409: { description: 'Approval already decided' },
        422: { description: 'Signature invalid' },
      },
    },
    async (c) => {
      const { id } = c.req.valid('param')
      const payload = ApprovalDecisionRequest.parse(await c.req.json())

      const [existing] = await db.select().from(approvals).where(eq(approvals.id, id))
      if (!existing) return c.json({ error: 'Approval not found' }, 404)
      if (existing.status !== 'PENDING') return c.json({ error: 'Approval already decided' }, 409)

      const [approver] = await db
        .select({
          id: employees.id,
          isActive: employees.isActive,
          role: employees.role,
        })
        .from(employees)
        .where(eq(employees.id, existing.approverId))

      if (!approver) return c.json({ error: 'Approver not found' }, 404)
      if (!approver.isActive) return c.json({ error: 'Approver inactive' }, 403)
      if (approver.role !== 'APPROVER' && approver.role !== 'ADMIN') {
        return c.json({ error: 'Approver not permitted' }, 403)
      }

      const [walletRow] = await db
        .select({
          address: wallets.address,
        })
        .from(wallets)
        .where(
          and(
            eq(wallets.employeeId, existing.approverId),
            eq(wallets.isPrimary, true),
            eq(wallets.isVerified, true),
          ),
        )
        .limit(1)

      if (!walletRow) {
        return c.json({ error: 'Approver wallet not registered' }, 409)
      }

      const walletAddress = walletRow.address.toLowerCase() as `0x${string}`

      let verification
      try {
        verification = await verifyApprovalSignature(db, {
          walletAddress,
          approvalId: existing.id,
          requestType: existing.requestType,
          decision: payload.decision,
          comments: payload.comments,
          signature: payload.signature as `0x${string}`,
          nonce: payload.nonce as `0x${string}`,
        })
      } catch (error) {
        if (error instanceof Error) {
          return c.json({ error: error.message }, 422)
        }
        return c.json({ error: 'Invalid signature' }, 422)
      }

      const now = new Date()
      const commentsHash = verification.commentsHash
      const { r, s, v } = verification.signature

      const [updated] = await db
        .update(approvals)
        .set({
          status: payload.decision,
          comments: payload.comments ?? null,
          commentsHash,
          signature: payload.signature,
          signatureR: r,
          signatureS: s,
          signatureV: v,
          signedAt: now,
          decidedAt: now,
        })
        .where(and(eq(approvals.id, id), eq(approvals.status, 'PENDING')))
        .returning()

      if (!updated) {
        return c.json({ error: 'Approval already decided' }, 409)
      }

      await syncRequestStatus(existing.requestType, existing.requestId)
      const requesterMeta = await collectRequesterMeta(db, [
        { requestType: updated.requestType, requestId: updated.requestId },
      ])
      return c.json(mapApproval(updated, requesterMeta.get(approvalKey(updated.requestType, updated.requestId))))
    },
  )

  app.openapi(
    {
      method: 'post',
      path: '/approvals/meta/prepare',
      tags: ['Approvals'],
      request: {
        body: { required: true, content: { 'application/json': { schema: ApprovalMetaPrepareSchema } } },
      },
      responses: {
        200: {
          description: 'Prepare typed data for approval meta-transaction',
          content: { 'application/json': { schema: MetaPrepareResponseSchema } },
        },
      },
    },
    async (c) => {
      const payload =
        (c.req as any).valid?.('json') ?? ApprovalMetaPrepareSchema.parse(await c.req.json())
      const to = (payload.multisigAddress ?? chainConfig.companyMultisigAddress) as string | undefined
      if (!to) {
        throw new DomainError('CompanyMultisig contract address is not configured', 500)
      }
      const calldata = encodeCollectApproval({
        requestId: payload.requestId as `0x${string}`,
        signer: payload.approver as `0x${string}`,
        role: approvalRoleId[payload.role],
      })
      const result = await metaService.prepare({
        from: payload.approver,
        to,
        gas: payload.gasLimit,
        deadline: payload.deadline,
        data: calldata,
      })
      return c.json(MetaPrepareResponseSchema.parse(result))
    },
  )

  app.openapi(
    {
      method: 'post',
      path: '/approvals/meta/submit',
      tags: ['Approvals'],
      request: {
        body: { required: true, content: { 'application/json': { schema: ApprovalMetaSubmitSchema } } },
      },
      responses: {
        200: {
          description: 'Forward signed approval meta-transaction',
          content: { 'application/json': { schema: MetaSubmitResponseSchema } },
        },
      },
    },
    async (c) => {
      const payload =
        (c.req as any).valid?.('json') ?? ApprovalMetaSubmitSchema.parse(await c.req.json())

      // Submit the meta-transaction to blockchain
      const result = await metaService.submit(payload)

      // If approvalId is provided, update the database with blockchain tx hash and status
      if (payload.approvalId) {
        try {
          // First, fetch the approval to get requestType and requestId for sync
          const [approval] = await db
            .select()
            .from(approvals)
            .where(eq(approvals.id, payload.approvalId))

          if (!approval) {
            throw new Error(`Approval ${payload.approvalId} not found`)
          }

          const now = new Date()
          await db
            .update(approvals)
            .set({
              status: 'APPROVED',
              decidedAt: now,
              blockchainTxHash: result.txHash,
              blockchainConfirmedAt: now,
              blockchainSynced: true,
              updatedAt: now,
            })
            .where(eq(approvals.id, payload.approvalId))

          console.log(`[Approvals] Updated approval ${payload.approvalId} with tx ${result.txHash} - Status set to APPROVED`)

          // Sync the parent request status (e.g., PENDING → APPROVED when all approvals complete)
          await syncRequestStatus(approval.requestType, approval.requestId)
          console.log(`[Approvals] Synced request status for ${approval.requestType}:${approval.requestId}`)
        } catch (error) {
          console.error(`[Approvals] Failed to update approval ${payload.approvalId}:`, error)
          // Don't fail the request if database update fails - blockchain tx already succeeded
        }
      }

      return c.json(MetaSubmitResponseSchema.parse(result))
    },
  )
}

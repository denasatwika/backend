import { z } from '@hono/zod-openapi'
import type { Context } from 'hono'

import { MultisigApprovalsService } from '../services/multisig-approvals.service'
import { DomainError } from '../types/errors'

const addressSchema = z
  .string()
  .regex(/^0x[0-9a-fA-F]{40}$/, 'Expected checksummed address starting with 0x')

const hexSchema = z
  .string()
  .regex(/^0x[0-9a-fA-F]*$/, 'Expected hex string with 0x prefix')

const multisigRoleSchema = z.enum(['NONE', 'SUPERVISOR', 'CHIEF', 'HR'])

export const SetApproverRoleRequestSchema = z.object({
  walletAddress: addressSchema,
  role: multisigRoleSchema,
  employeeId: z.string().uuid().optional(),
})

export const SetApproverRoleResponseSchema = z.object({
  id: z.string().uuid(),
  walletAddress: addressSchema,
  role: multisigRoleSchema,
})

export const GetApproversResponseSchema = z.array(
  z.object({
    id: z.string().uuid(),
    walletAddress: addressSchema,
    role: multisigRoleSchema,
    employeeId: z.string().uuid().nullable(),
  })
)

export const GetApprovalStateResponseSchema = z.object({
  requestId: hexSchema,
  approvalCount: z.number(),
  threshold: z.number(),
  thresholdReached: z.boolean(),
  executed: z.boolean(),
  approvals: z.array(
    z.object({
      approverAddress: addressSchema,
      approverRole: multisigRoleSchema,
      approvedAt: z.string(),
      onChainConfirmed: z.boolean(),
      txHash: hexSchema.nullable(),
    })
  ),
})

export const RecordApprovalRequestSchema = z.object({
  requestId: hexSchema,
  approverAddress: addressSchema,
  approverRole: multisigRoleSchema,
  signature: hexSchema.optional(),
  leaveRequestId: z.string().uuid().optional(),
  txHash: hexSchema.optional(),
})

export const RecordApprovalResponseSchema = z.object({
  id: z.string().uuid(),
  requestId: hexSchema,
})

export const RecordRejectionRequestSchema = z.object({
  requestId: hexSchema,
  rejectorAddress: addressSchema,
  rejectorRole: multisigRoleSchema,
  reason: z.string().min(1, 'Rejection reason is required').max(500, 'Rejection reason too long (max 500 chars)'),
  signature: hexSchema.optional(),
  leaveRequestId: z.string().uuid().optional(),
  txHash: hexSchema.optional(),
})

export const RecordRejectionResponseSchema = z.object({
  id: z.string().uuid(),
  requestId: hexSchema,
})

export class MultisigApprovalsController {
  private readonly service: MultisigApprovalsService

  constructor(service?: MultisigApprovalsService) {
    this.service = service ?? new MultisigApprovalsService()
  }

  setApproverRole = async (c: Context) => {
    const payload = (c.req as any).valid?.('json') ?? SetApproverRoleRequestSchema.parse(await c.req.json())

    // TODO: Add admin check here
    // const user = c.get('user')
    // if (!user || user.role !== 'ADMIN') {
    //   throw new DomainError('Only admins can set approver roles', 403)
    // }

    const result = await this.service.setApproverRole({
      walletAddress: payload.walletAddress,
      role: payload.role,
      employeeId: payload.employeeId,
      // assignedBy: user.id,
    })

    return c.json(SetApproverRoleResponseSchema.parse(result))
  }

  getApprovers = async (c: Context) => {
    const approvers = await this.service.getAllApprovers()
    return c.json(GetApproversResponseSchema.parse(approvers))
  }

  getApprovalState = async (c: Context) => {
    const requestId = c.req.param('requestId')
    if (!requestId) {
      throw new DomainError('requestId is required', 400)
    }

    const state = await this.service.getApprovalState({ requestId: requestId as `0x${string}` })

    return c.json(
      GetApprovalStateResponseSchema.parse({
        ...state,
        approvals: state.approvals.map((a) => ({
          ...a,
          approvedAt: a.approvedAt.toISOString(),
        })),
      })
    )
  }

  recordApproval = async (c: Context) => {
    const payload = (c.req as any).valid?.('json') ?? RecordApprovalRequestSchema.parse(await c.req.json())

    const result = await this.service.recordApproval({
      requestId: payload.requestId as `0x${string}`,
      approverAddress: payload.approverAddress as `0x${string}`,
      approverRole: payload.approverRole,
      signature: payload.signature as `0x${string}` | undefined,
      leaveRequestId: payload.leaveRequestId,
      txHash: payload.txHash as `0x${string}` | undefined,
    })

    return c.json(RecordApprovalResponseSchema.parse(result))
  }

  recordRejection = async (c: Context) => {
    const payload = (c.req as any).valid?.('json') ?? RecordRejectionRequestSchema.parse(await c.req.json())

    const result = await this.service.recordRejection({
      requestId: payload.requestId as `0x${string}`,
      rejectorAddress: payload.rejectorAddress as `0x${string}`,
      rejectorRole: payload.rejectorRole,
      reason: payload.reason,
      signature: payload.signature as `0x${string}` | undefined,
      leaveRequestId: payload.leaveRequestId,
      txHash: payload.txHash as `0x${string}` | undefined,
    })

    return c.json(RecordRejectionResponseSchema.parse(result))
  }
}

import { z } from '@hono/zod-openapi'

import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { leaveTypeEnum, requestStatusEnum, employeeLevelEnum } from '../db/schema'
import { RequestAttachmentResponse } from '../lib/attachment-utils'
import { ApprovalError } from '../lib/approval'
import { DomainError } from '../types/errors'
import {
  LeaveRequestService,
  type LeaveRequestView,
  type LeaveRequestDecisionResult,
} from '../services/leave-request.service'

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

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

export class LeaveRequestsController {
  constructor(private readonly service = new LeaveRequestService()) {}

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

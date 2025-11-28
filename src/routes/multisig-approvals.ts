import { OpenAPIHono } from '@hono/zod-openapi'
import {
  MultisigApprovalsController,
  SetApproverRoleRequestSchema,
  SetApproverRoleResponseSchema,
  GetApproversResponseSchema,
  GetApprovalStateResponseSchema,
  RecordApprovalRequestSchema,
  RecordApprovalResponseSchema,
  RecordRejectionRequestSchema,
  RecordRejectionResponseSchema,
} from '../controllers/multisig-approvals.controller'
import type { AuthVariables } from '../types/hono'

export const registerMultisigApprovalsRoutes = (app: OpenAPIHono<{ Variables: AuthVariables }>) => {
  const controller = new MultisigApprovalsController()

  // Set approver role (admin only)
  app.openapi(
    {
      method: 'post',
      path: '/multisig/approvers',
      tags: ['Multisig'],
      request: {
        body: {
          required: true,
          content: { 'application/json': { schema: SetApproverRoleRequestSchema } },
        },
      },
      responses: {
        200: {
          description: 'Approver role set successfully',
          content: { 'application/json': { schema: SetApproverRoleResponseSchema } },
        },
      },
    },
    (c) => controller.setApproverRole(c)
  )

  // Get all approvers
  app.openapi(
    {
      method: 'get',
      path: '/multisig/approvers',
      tags: ['Multisig'],
      responses: {
        200: {
          description: 'List of all approvers',
          content: { 'application/json': { schema: GetApproversResponseSchema } },
        },
      },
    },
    (c) => controller.getApprovers(c)
  )

  // Get approval state for a specific request
  app.openapi(
    {
      method: 'get',
      path: '/multisig/approvals/:requestId',
      tags: ['Multisig'],
      responses: {
        200: {
          description: 'Approval state for the request',
          content: { 'application/json': { schema: GetApprovalStateResponseSchema } },
        },
      },
    },
    (c) => controller.getApprovalState(c)
  )

  // Record an approval
  app.openapi(
    {
      method: 'post',
      path: '/multisig/approvals',
      tags: ['Multisig'],
      request: {
        body: {
          required: true,
          content: { 'application/json': { schema: RecordApprovalRequestSchema } },
        },
      },
      responses: {
        200: {
          description: 'Approval recorded successfully',
          content: { 'application/json': { schema: RecordApprovalResponseSchema } },
        },
      },
    },
    (c) => controller.recordApproval(c)
  )

  // Record a rejection
  app.openapi(
    {
      method: 'post',
      path: '/multisig/rejections',
      tags: ['Multisig'],
      request: {
        body: {
          required: true,
          content: { 'application/json': { schema: RecordRejectionRequestSchema } },
        },
      },
      responses: {
        200: {
          description: 'Rejection recorded successfully',
          content: { 'application/json': { schema: RecordRejectionResponseSchema } },
        },
      },
    },
    (c) => controller.recordRejection(c)
  )
}

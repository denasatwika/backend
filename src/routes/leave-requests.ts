import type { AuthVariables } from '../types/hono'
import { OpenAPIHono } from '@hono/zod-openapi'
import { z } from '@hono/zod-openapi'

import {
  LeaveRequestsController,
  LeaveTypeSchema,
  RequestStatusSchema,
  LeaveCreateSchema,
  LeaveResponseSchema,
  LeaveDecisionSchema,
  LeaveDecisionResponseSchema,
  LeaveMetaPrepareSchema,
  LeaveMetaPrepareResponseSchema,
  LeaveMetaSubmitRequestSchema,
  LeaveMetaSubmitResponseSchema,
} from '../controllers/leave-requests.controller'

const ListLeaveRequestsQuery = z.object({
  status: RequestStatusSchema.optional(),
  leaveType: LeaveTypeSchema.optional(),
  requesterId: z.string().uuid().optional(),
})

export function registerLeaveRequestRoutes(app: OpenAPIHono<{ Variables: AuthVariables }>) {
  const controller = new LeaveRequestsController()

  app.openapi(
    {
      method: 'get',
      path: '/leave-requests',
      tags: ['Leave Requests'],
      request: { query: ListLeaveRequestsQuery },
      responses: {
        200: {
          description: 'Leave requests list',
          content: { 'application/json': { schema: LeaveResponseSchema.array() } },
        },
      },
    },
    (c) => controller.list(c),
  )

  app.openapi(
    {
      method: 'post',
      path: '/leave-requests',
      tags: ['Leave Requests'],
      request: {
        body: { required: true, content: { 'application/json': { schema: LeaveCreateSchema } } },
      },
      responses: {
        201: { description: 'Created', content: { 'application/json': { schema: LeaveResponseSchema } } },
        404: { description: 'Requester not found' },
        422: { description: 'Approval chain unavailable' },
      },
    },
    (c) => controller.create(c),
  )

  app.openapi(
    {
      method: 'post',
      path: '/leave-requests/{id}/approve',
      tags: ['Leave Requests'],
      request: {
        params: z.object({ id: z.string().uuid() }),
        body: { required: true, content: { 'application/json': { schema: LeaveDecisionSchema } } },
      },
      responses: {
        200: {
          description: 'Approved',
          content: { 'application/json': { schema: LeaveDecisionResponseSchema } },
        },
        403: { description: 'Forbidden' },
        404: { description: 'Not found' },
        409: { description: 'Stage not pending' },
      },
    },
    (c) => controller.approve(c),
  )

  app.openapi(
    {
      method: 'post',
      path: '/leave-requests/{id}/reject',
      tags: ['Leave Requests'],
      request: {
        params: z.object({ id: z.string().uuid() }),
        body: { required: true, content: { 'application/json': { schema: LeaveDecisionSchema } } },
      },
      responses: {
        200: {
          description: 'Rejected',
          content: { 'application/json': { schema: LeaveDecisionResponseSchema } },
        },
        403: { description: 'Forbidden' },
        404: { description: 'Not found' },
        409: { description: 'Stage not pending' },
      },
    },
    (c) => controller.reject(c),
  )

  app.openapi(
    {
      method: 'get',
      path: '/leave-requests/{id}',
      tags: ['Leave Requests'],
      request: { params: z.object({ id: z.string().uuid() }) },
      responses: {
        200: { description: 'Detail', content: { 'application/json': { schema: LeaveResponseSchema } } },
        404: { description: 'Not found' },
      },
    },
    (c) => controller.getById(c),
  )

  app.openapi(
    {
      method: 'get',
      path: '/leave-requests/by-user/{userId}',
      tags: ['Leave Requests'],
      request: { params: z.object({ userId: z.string().uuid() }) },
      responses: {
        200: { description: 'Detail', content: { 'application/json': { schema: LeaveResponseSchema } } },
        404: { description: 'Not found' },
      },
    },
    (c) => controller.getByRequester(c),
  )

  app.openapi(
    {
      method: 'post',
      path: '/leave-requests/meta/prepare',
      tags: ['Leave Requests'],
      request: {
        body: { required: true, content: { 'application/json': { schema: LeaveMetaPrepareSchema } } },
      },
      responses: {
        200: {
          description: 'Prepare typed data for leave request meta-transaction',
          content: { 'application/json': { schema: LeaveMetaPrepareResponseSchema } },
        },
      },
    },
    (c) => controller.prepareMeta(c),
  )

  app.openapi(
    {
      method: 'post',
      path: '/leave-requests/meta/submit',
      tags: ['Leave Requests'],
      request: {
        body: { required: true, content: { 'application/json': { schema: LeaveMetaSubmitRequestSchema } } },
      },
      responses: {
        200: {
          description: 'Forward signed leave request meta-transaction',
          content: { 'application/json': { schema: LeaveMetaSubmitResponseSchema } },
        },
      },
    },
    (c) => controller.submitMeta(c),
  )
}

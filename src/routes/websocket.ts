import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { websocketService } from '../services/websocket.service'
import type { AuthVariables } from '../types/hono'

const app = new OpenAPIHono<{ Variables: AuthVariables }>()

// ============ Schemas ============

const WebSocketStatsSchema = z
  .object({
    totalClients: z.number().openapi({ example: 5 }),
    authenticatedClients: z.number().openapi({ example: 3 }),
  })
  .openapi('WebSocketStats')

// ============ Routes ============

/**
 * Get WebSocket connection statistics
 */
const getStatsRoute = createRoute({
  method: 'get',
  path: '/websocket/stats',
  tags: ['WebSocket'],
  summary: 'Get WebSocket connection statistics',
  responses: {
    200: {
      description: 'WebSocket statistics',
      content: {
        'application/json': {
          schema: WebSocketStatsSchema,
        },
      },
    },
  },
})

app.openapi(getStatsRoute, (c) => {
  const stats = websocketService.getStats()
  return c.json(stats)
})

/**
 * Health check for WebSocket service
 */
const healthCheckRoute = createRoute({
  method: 'get',
  path: '/websocket/health',
  tags: ['WebSocket'],
  summary: 'WebSocket service health check',
  responses: {
    200: {
      description: 'Service is healthy',
      content: {
        'application/json': {
          schema: z.object({
            status: z.string().openapi({ example: 'healthy' }),
            message: z.string().openapi({ example: 'WebSocket service is running' }),
          }),
        },
      },
    },
  },
})

app.openapi(healthCheckRoute, (c) => {
  return c.json({
    status: 'healthy',
    message: 'WebSocket service is running',
  })
})

export function registerWebSocketRoutes(parentApp: OpenAPIHono<{ Variables: AuthVariables }>) {
  parentApp.route('/', app)
}

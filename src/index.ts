// src/index.ts
import { OpenAPIHono } from '@hono/zod-openapi'
import { Scalar } from '@scalar/hono-api-reference'
import { cors } from 'hono/cors'

// route registrars (keep your existing ones)
import { registerDepartmentRoutes } from './routes/department'
import { registerEmployeeRoutes } from './routes/employee'
import { registerWalletRoutes } from './routes/wallet'
import { registerRequestRoutes } from './routes/requests'
import { registerAuthRoutes } from './routes/auth' // <-- new
import { registerOvertimeRequestRoutes } from './routes/overtime-requests'
import { registerLeaveRequestRoutes } from './routes/leave-requests'
import { registerApprovalRoutes } from './routes/approvals'
import { registerUploadRoutes } from './routes/uploads'
import { registerAdminDashboardRoutes } from './routes/admin-dashboard'

const app = new OpenAPIHono()

// CORS (frontend and backend are on different origins/ports)
app.use(
  '*',
  cors({
    origin: (origin) => {
      const allowed = new Set([Bun.env.APP_ORIGIN ?? 'http://localhost:3000'])
      return origin && allowed.has(origin) ? origin : ''
    },
    credentials: true,
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization'],
  }),
)

// OpenAPI: security scheme
app.openAPIRegistry.registerComponent('securitySchemes', 'bearerAuth', {
  type: 'http',
  scheme: 'bearer',
  bearerFormat: 'JWT',
})

// OpenAPI: document route
app.doc('/openapi.json', {
  openapi: '3.1.0',
  info: { title: 'MyBaliola', version: '1.0.0' },
  servers: [
    {
      // this should point to the API, not the Next app
      url: Bun.env.API_BASE_URL ?? `http://localhost:${Bun.env.PORT ?? 8787}`,
    },
  ],
  tags: [
    { name: 'Auth' },                // <-- new tag group
    { name: 'Employees' },
    { name: 'Departments' },
    { name: 'Wallets' },
    { name: 'Requests' },
    { name: 'Overtime Requests' },
    { name: 'Leave Requests' },
    { name: 'Approvals' },
    { name: 'Admin' },
    { name: 'Uploads' },
  ],
  'x-tagGroups': [
    { name: 'Auth', tags: ['Auth'] },
    { name: 'Core', tags: ['Employees', 'Departments', 'Wallets'] },
    { name: 'Processes', tags: ['Requests', 'Overtime Requests', 'Leave Requests', 'Approvals', 'Uploads'] },
    { name: 'Operations', tags: ['Admin'] },
  ],
})

// Scalar docs UI
app.get(
  '/docs',
  Scalar({
    url: '/openapi.json',  // or whatever your OpenAPI JSON endpoint is
    theme: 'deepSpace',
  })
)

app.get('/', (c) => c.text('Login Wallet API is up'))

// Mount routes
registerAuthRoutes(app)         // <-- mount auth first or anywhere you like
registerEmployeeRoutes(app)
registerDepartmentRoutes(app)
registerWalletRoutes(app)
registerRequestRoutes(app)
registerOvertimeRequestRoutes(app)
registerLeaveRequestRoutes(app)
registerApprovalRoutes(app)
registerAdminDashboardRoutes(app)
registerUploadRoutes(app)

// Bun server export (for Bun.serve)
export default {
  port: Number(Bun.env.PORT ?? 8787),
  fetch: app.fetch,
}

import { OpenAPIHono } from '@hono/zod-openapi'
import { Scalar } from '@scalar/hono-api-reference'

import { registerDepartmentRoutes } from './routes/department'
import { registerEmployeeRoutes } from './routes/employee'
import { registerWalletRoutes } from './routes/wallet'
import { registerRequestRoutes } from './routes/requests'

const app = new OpenAPIHono()

app.openAPIRegistry.registerComponent('securitySchemes', 'bearerAuth', {
  type: 'http',
  scheme: 'bearer',
  bearerFormat: 'JWT',
})

app.doc('/openapi.json', {
  openapi: '3.1.0',
  info: {
    title: 'Login Wallet POC API',
    version: '1.0.0',
  },
  servers: [
    {
      url: Bun.env.API_BASE_URL ?? 'http://localhost:3000',
    },
  ],
  tags: [
    { name: 'Employees' },
    { name: 'Departments' },
    { name: 'Wallets' },
    { name: 'Requests' },
  ],
  'x-tagGroups': [
    { name: 'Core', tags: ['Employees', 'Departments', 'Wallets'] },
    { name: 'Processes', tags: ['Requests'] },
  ],
})

app.get('/docs',
  Scalar({
    spec: { url: '/openapi.json' },
    theme: 'deepSpace',
  }),
)

app.get('/', (c) => c.text('Login Wallet API is up'))

registerEmployeeRoutes(app)
registerDepartmentRoutes(app)
registerWalletRoutes(app)
registerRequestRoutes(app)

export default {
  port: Number(Bun.env.PORT ?? 3000),
  fetch: app.fetch,
}

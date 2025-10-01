import { OpenAPIHono } from '@hono/zod-openapi'
import { Scalar } from '@scalar/hono-api-reference'

import { registerDepartmentRoutes } from './routes/department'
import { registerEmployeeRoutes } from './routes/employee'
import { registerWalletRoutes } from './routes/wallet'
import { registerRequestRoutes } from './routes/requests'

const app = new OpenAPIHono()

registerDepartmentRoutes(app)
registerEmployeeRoutes(app)
registerWalletRoutes(app)
registerRequestRoutes(app)

app.doc('/openapi.json', {
  openapi: '3.1.0',
  info: {
    title: 'Login Wallet POC API',
    version: '1.0.0',
  },
})

app.get('/reference', Scalar({ specUrl: '/openapi.json' }))
app.get('/', (c) => c.redirect('/reference'))

export default app

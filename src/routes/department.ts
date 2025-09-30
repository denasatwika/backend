import { OpenAPIHono, z } from '@hono/zod-openapi'
import { departments } from '../db/schema'
import { db } from '../db/db'

const Department = z.object({
    id: z.uuid(),
    name: z.string().length(100),
    code: z.string().length(10),
    description: z.string(),
})

const NewDepartment = z.object({
    name: z.string().length(100),
    code: z.string().length(10),
    description: z.string().optional(),
})

export function departmentRoutes(app: OpenAPIHono) {
    app.get('/departments', async (c) => {
        const allDepartments = await db.select().from(departments)
        return c.json(allDepartments)
    })
}
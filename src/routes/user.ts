import type { OpenAPIHono } from '@hono/zod-openapi'
import { z } from '@hono/zod-openapi'
import { db } from '../db/db'
import { users } from '../db/schema'
import { eq } from 'drizzle-orm'

const User = z.object({
    id: z.uuid(),
    fullName: z.string(),
    email: z.email(),
    phone: z.string(),
    employmentTypeId: z.uuid(),
    departmentId: z.uuid(),
    positionId: z.uuid(),
    roleId: z.uuid(),
    employeeLevelId: z.uuid(),
}).openapi('User')

const UserCreate = z.object({
    fullName: z.string().min(1),
    email: z.email(),
    phone: z.string(),
    employmentTypeId: z.uuid(),
    departmentId: z.uuid(),
    positionId: z.uuid(),
    roleId: z.uuid(),
    employeeLevelId: z.uuid()
}).openapi('UserCreate')

export function registerUser(app: OpenAPIHono) {
    app.openapi({
        method: 'get',
        path: '/users',
        tag: ['User'],
        responses: {
            200: {
                description: 'List',
                content: {
                    "application/json": {
                        schema: z.array(User)
                    }
                }
            }
        }
    }, async (c) => c.json(await db.select().from(users)))

    app.openapi({
        method: 'post',
        path: '/users',
        tag: ['User'],
        request: {
            body: {
                content: {
                    "application/json": {
                        schema: UserCreate
                    }
                }
            }
        },
        responses: {
            201: {
                description: 'Created',
                content: {
                    'application/json': {
                        schema: User
                    }
                }
            },
            // 400: {
            // }
        }
    },
    async (c) => {
        const v = UserCreate.parse(await c.req.json())
        const { hireDate: _ignore, ...rest } = v as any
        
        const [row] = await db.insert(users).values({ id: crypto.randomUUID(), ...rest, isActive: true}).returning()

        return c.json(row, 201)
    })

    app.openapi({
        method: 'get',
        path: 'users/{id}',
        tag: ['User'],
        request: {
            params: z.object ({
                id: z.uuid()
            })
        },
        responses: {
            200: {
                description: 'OK',
                content: {
                    "application/json": {
                        schema: z.array(User)
                    }
                }
            },
            404: {
                description: 'Not Found'
            }
        }
    }, async (c) => {
        const { id } = c.req.valid('param')
        const [row] = await db.select().from(users).where(eq(users.id, id))
        return row ? c.json(row) : c.notFound()
    })
}
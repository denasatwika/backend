import type { AuthVariables } from '../types/hono'
import { randomUUID } from 'node:crypto'

import { eq } from 'drizzle-orm'
import type { InferSelectModel } from 'drizzle-orm'
import { OpenAPIHono } from '@hono/zod-openapi'
import { z } from '@hono/zod-openapi'

import { db } from '../db/db'
import { departments } from '../db/schema'

type DepartmentRow = InferSelectModel<typeof departments>

const DepartmentResponse = z.object({
    id: z.uuid(),
    name: z.string(),
    code: z.string(),
    description: z.string().nullable(),
})

const DepartmentCreate = z
    .object({
        name: z.string().min(1).max(100),
        code: z.string().min(1).max(10),
        description: z.string().max(500).optional(),
    })
    .openapi('DepartmentCreate')

const DepartmentUpdate = DepartmentCreate.partial()

const mapDepartment = (row: DepartmentRow) => ({
    id: row.id,
    name: row.name,
    code: row.code,
    description: row.description ?? null,
})

export function registerDepartmentRoutes(app: OpenAPIHono<{ Variables: AuthVariables }>) {
    app.openapi(
        {
            method: 'get',
            path: '/departments',
            tags: ['Departments'],
            responses: {
                200: {
                    description: 'Department list',
                    content: { 'application/json': { schema: DepartmentResponse.array() } },
                },
            },
        },
        async (c) => {
            const rows = await db.select().from(departments)
            return c.json(rows.map(mapDepartment))
        },
    )

    app.openapi(
        {
            method: 'post',
            path: '/departments',
            tags: ['Departments'],
            request: {
                body: {
                    required: true,
                    content: { 'application/json': { schema: DepartmentCreate } },
                },
            },
            responses: {
                201: { description: 'Created', content: { 'application/json': { schema: DepartmentResponse } } },
                409: { description: 'Code already exists' },
            },
        },
        async (c) => {
            const payload = DepartmentCreate.parse(await c.req.json())

            const [existing] = await db
                .select({ id: departments.id })
                .from(departments)
                .where(eq(departments.code, payload.code))

            if (existing) return c.json({ error: 'Department code already exists' }, 409)

            const [created] = await db
                .insert(departments)
                .values({
                    id: randomUUID(),
                    name: payload.name,
                    code: payload.code,
                    description: payload.description ?? null,
                })
                .returning()

            return c.json(mapDepartment(created), 201)
        },
    )

    app.openapi(
        {
            method: 'get',
            path: '/departments/{id}',
            tags: ['Departments'],
            request: { params: z.object({ id: z.string().uuid() }) },
            responses: {
                200: { description: 'Detail', content: { 'application/json': { schema: DepartmentResponse } } },
                404: { description: 'Not found' },
            },
        },
        async (c) => {
            const { id } = c.req.valid('param')
            const [row] = await db.select().from(departments).where(eq(departments.id, id))
            if (!row) return c.json({ error: 'Department not found' }, 404)
            return c.json(mapDepartment(row))
        },
    )

    app.openapi(
        {
            method: 'patch',
            path: '/departments/{id}',
            tags: ['Departments'],
            request: {
                params: z.object({ id: z.string().uuid() }),
                body: {
                    required: true,
                    content: { 'application/json': { schema: DepartmentUpdate } },
                },
            },
            responses: {
                200: { description: 'Updated', content: { 'application/json': { schema: DepartmentResponse } } },
                400: { description: 'No fields provided' },
                404: { description: 'Not found' },
            },
        },
        async (c) => {
            const { id } = c.req.valid('param')
            const payload = DepartmentUpdate.parse(await c.req.json())

            const entries = Object.entries(payload).filter(([, value]) => value !== undefined)
            if (!entries.length) return c.json({ error: 'No fields provided' }, 400)

            if (payload.code) {
                const [duplicate] = await db
                    .select({ id: departments.id })
                    .from(departments)
                    .where(eq(departments.code, payload.code))
                if (duplicate && duplicate.id !== id) {
                    return c.json({ error: 'Department code already exists' }, 409)
                }
            }

            const [updated] = await db
                .update(departments)
                .set(Object.fromEntries(entries))
                .where(eq(departments.id, id))
                .returning()

            if (!updated) return c.json({ error: 'Department not found' }, 404)
            return c.json(mapDepartment(updated))
        },
    )

    app.openapi(
        {
            method: 'delete',
            path: '/departments/{id}',
            tags: ['Departments'],
            request: { params: z.object({ id: z.string().uuid() }) },
            responses: {
                204: { description: 'Deleted' },
                404: { description: 'Not found' },
            },
        },
        async (c) => {
            const { id } = c.req.valid('param')
            const [deleted] = await db.delete(departments).where(eq(departments.id, id)).returning()
            if (!deleted) return c.json({ error: 'Department not found' }, 404)
            return c.body(null, 204)
        },
    )
}

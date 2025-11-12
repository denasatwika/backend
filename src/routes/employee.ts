import type { AuthVariables } from '../types/hono'
import { randomUUID } from 'node:crypto'

import { eq } from 'drizzle-orm'
import type { InferSelectModel } from 'drizzle-orm'
import { OpenAPIHono } from '@hono/zod-openapi'
import { z } from '@hono/zod-openapi'

import { db } from '../db/db'
import { departments, employees, employmentTypeEnum, employeeLevelEnum, employeeRoleEnum } from '../db/schema'
import { presentEmployeeRole } from '../lib/employee'

type EmployeeRow = InferSelectModel<typeof employees>

const EmploymentType = z.enum(employmentTypeEnum.enumValues)
const EmployeeLevel = z.enum(employeeLevelEnum.enumValues)
const EmployeeRole = z.enum(employeeRoleEnum.enumValues)

const EmployeeResponse = z.object({
  id: z.string().uuid(),
  fullName: z.string(),
  email: z.string().email(),
  phone: z.string(),
  employmentType: EmploymentType,
  level: EmployeeLevel,
  role: EmployeeRole,
  departmentId: z.string().uuid(),
  isActive: z.boolean(),
  createdAt: z.string().datetime().nullable(),
  updatedAt: z.string().datetime().nullable(),
})

const EmployeeCreate = z
    .object({
        fullName: z.string().min(1),
        email: z.string().email(),
        phone: z.string().min(5),
        employmentType: EmploymentType,
        level: EmployeeLevel,
        role: EmployeeRole.optional(),
        departmentId: z.string().uuid(),
        isActive: z.boolean().optional(),
    })
    .openapi('EmployeeCreate')

const EmployeeUpdate = EmployeeCreate.partial().extend({
    email: z.string().email().optional(),
})

const mapEmployee = (row: EmployeeRow) => ({
  id: row.id,
  fullName: row.fullName,
  email: row.email,
  phone: row.phone,
  employmentType: row.employmentType,
  level: row.level,
  role: presentEmployeeRole(row.role),
  departmentId: row.departmentId,
  isActive: row.isActive,
  createdAt: row.createdAt ? row.createdAt.toISOString() : null,
  updatedAt: row.updatedAt ? row.updatedAt.toISOString() : null,
})

export function registerEmployeeRoutes(app: OpenAPIHono<{ Variables: AuthVariables }>) {
    app.openapi(
        {
            method: 'get',
            path: '/employees',
            tags: ['Employees'],
            responses: {
                200: {
                    description: 'List employees',
                    content: { 'application/json': { schema: EmployeeResponse.array() } },
                },
            },
        },
        async (c) => {
            const rows = await db.select().from(employees)
            return c.json(rows.map(mapEmployee))
        },
    )

    app.openapi(
        {
            method: 'post',
            path: '/employees',
            tags: ['Employees'],
            request: {
                body: {
                    required: true,
                    content: { 'application/json': { schema: EmployeeCreate } },
                },
            },
            responses: {
                201: { description: 'Employee created', content: { 'application/json': { schema: EmployeeResponse } } },
                400: { description: 'Validation error' },
                404: { description: 'Department not found' },
            },
        },
        async (c) => {
            const payload = EmployeeCreate.parse(await c.req.json())

            const [department] = await db
                .select({ id: departments.id })
                .from(departments)
                .where(eq(departments.id, payload.departmentId))
            if (!department) return c.json({ error: 'Department not found' }, 404)

            const [duplicate] = await db
                .select({ id: employees.id })
                .from(employees)
                .where(eq(employees.email, payload.email))
            if (duplicate) return c.json({ error: 'Email already in use' }, 400)

            const [created] = await db
                .insert(employees)
                .values({
                    id: randomUUID(),
                    fullName: payload.fullName,
                    email: payload.email,
                    phone: payload.phone,
                    employmentType: payload.employmentType,
                    level: payload.level,
                    role: payload.role ?? 'USER',
                    departmentId: payload.departmentId,
                    isActive: payload.isActive ?? true,
                })
                .returning()

            return c.json(mapEmployee(created), 201)
        },
    )

    app.openapi(
        {
            method: 'get',
            path: '/employees/{id}',
            tags: ['Employees'],
            request: { params: z.object({ id: z.string().uuid() }) },
            responses: {
                200: { description: 'Employee detail', content: { 'application/json': { schema: EmployeeResponse } } },
                404: { description: 'Not found' },
            },
        },
        async (c) => {
            const { id } = c.req.valid('param')
            const [row] = await db.select().from(employees).where(eq(employees.id, id))
            if (!row) return c.json({ error: 'Employee not found' }, 404)
            return c.json(mapEmployee(row))
        },
    )

    app.openapi(
        {
            method: 'patch',
            path: '/employees/{id}',
            tags: ['Employees'],
            request: {
                params: z.object({ id: z.string().uuid() }),
                body: {
                    required: true,
                    content: { 'application/json': { schema: EmployeeUpdate } },
                },
            },
            responses: {
                200: { description: 'Employee updated', content: { 'application/json': { schema: EmployeeResponse } } },
                400: { description: 'Invalid payload' },
                404: { description: 'Not found' },
            },
        },
        async (c) => {
            const { id } = c.req.valid('param')
            const payload = EmployeeUpdate.parse(await c.req.json())

            const entries = Object.entries(payload).filter(([, value]) => value !== undefined)
            if (!entries.length) return c.json({ error: 'No fields provided for update' }, 400)

            if (payload.departmentId) {
                const [department] = await db
                    .select({ id: departments.id })
                    .from(departments)
                    .where(eq(departments.id, payload.departmentId))
                if (!department) return c.json({ error: 'Department not found' }, 404)
            }

            if (payload.email) {
                const [duplicate] = await db
                    .select({ id: employees.id })
                    .from(employees)
                    .where(eq(employees.email, payload.email))
                if (duplicate && duplicate.id !== id) return c.json({ error: 'Email already in use' }, 400)
            }

            const [updated] = await db
                .update(employees)
                .set(Object.fromEntries(entries))
                .where(eq(employees.id, id))
                .returning()

            if (!updated) return c.json({ error: 'Employee not found' }, 404)
            return c.json(mapEmployee(updated))
        },
    )

    app.openapi(
        {
            method: 'delete',
            path: '/employees/{id}',
            tags: ['Employees'],
            request: { params: z.object({ id: z.string().uuid() }) },
            responses: {
                204: { description: 'Deleted' },
                404: { description: 'Not found' },
            },
        },
        async (c) => {
            const { id } = c.req.valid('param')
            const [removed] = await db.delete(employees).where(eq(employees.id, id)).returning()
            if (!removed) return c.json({ error: 'Employee not found' }, 404)
            return c.body(null, 204)
        },
    )
}

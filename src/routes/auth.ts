// src/routes/auth.ts
import { randomUUID } from 'node:crypto'
import { and, desc, eq, gt, isNull } from 'drizzle-orm'
import { SignJWT, jwtVerify } from 'jose'
import { OpenAPIHono } from '@hono/zod-openapi'
import { z } from '@hono/zod-openapi'
import { setCookie, getCookie, deleteCookie } from 'hono/cookie'
import { verifyMessage } from 'viem'

import { db } from '../db/db'
import { authNonces, wallets, employees, departments } from '../db/schema' // <- add departments
import { derivePrimaryRole, deriveRoles } from '../lib/employee'

const COOKIE_NAME = 'access_token'
const JWT_SECRET = new TextEncoder().encode(Bun.env.JWT_SECRET ?? 'dev-secret')
const USE_SECURE_COOKIE = Bun.env.NODE_ENV === 'production'

const AddressSchema = z.string().regex(/^0x[a-fA-F0-9]{40}$/)
const SignatureSchema = z.string().regex(/^0x[a-fA-F0-9]{130}$/)

const NonceQuerySchema = z.object({ address: AddressSchema })
const NonceResponseSchema = z.object({
    address: z.string(),
    nonce: z.string(),
    expiresAt: z.string().datetime(),
})

const LoginBodySchema = z.object({
    address: AddressSchema,
    signature: SignatureSchema,
}).openapi('AuthLogin')

const RoleEnum = z.enum(['user', 'approver', 'admin'])

const SessionUserSchema = z.object({
    id: z.string(),                                  // employee id
    address: z.string(),
    roles: z.array(RoleEnum).nonempty(),
    primaryRole: RoleEnum,
    name: z.string().nullable().optional(),
    department: z.string().nullable().optional(),
})

const LoginResponseSchema = z.object({
    ok: z.literal(true),
    user: SessionUserSchema.optional(),
})

const SessionResponseSchema = z.object({
    user: SessionUserSchema,
})
const LogoutResponseSchema = z.object({ ok: z.literal(true) })
const ErrorResponseSchema = z.object({ error: z.string() })

type NonceResponse = z.infer<typeof NonceResponseSchema>
type LoginBody = z.infer<typeof LoginBodySchema>
type LoginResponse = z.infer<typeof LoginResponseSchema>
type SessionResponse = z.infer<typeof SessionResponseSchema>
type LogoutResponse = z.infer<typeof LogoutResponseSchema>
type ErrorResponse = z.infer<typeof ErrorResponseSchema>

async function signJwt(payload: Record<string, unknown>, expiresIn = '1d') {
    return new SignJWT(payload).setProtectedHeader({ alg: 'HS256' }).setExpirationTime(expiresIn).sign(JWT_SECRET)
}
async function verifyJwt<T>(token: string) {
    const { payload } = await jwtVerify(token, JWT_SECRET)
    return payload as T
}
const normaliseAddress = (value: string) => value.trim().toLowerCase()

type SessionUser = z.infer<typeof SessionUserSchema>

const buildSessionUser = async (employeeId: string, address: string): Promise<SessionUser | null> => {
    const row = await db
        .select({
            id: employees.id,
            role: employees.role,
            fullName: employees.fullName,
            departmentName: departments.name,
            departmentCode: departments.code,
        })
        .from(employees)
        .leftJoin(departments, eq(departments.id, employees.departmentId))
        .where(eq(employees.id, employeeId))
        .limit(1)
        .then((rows) => rows[0])

    if (!row) return null

    const roles = deriveRoles(row.role)
    const primaryRole = derivePrimaryRole(row.role)

    return {
        id: row.id,
        address,
        roles,
        primaryRole,
        name: row.fullName ?? null,
        department: row.departmentName ?? null,
    }
}

export function registerAuthRoutes(app: OpenAPIHono) {
    // --- GET /auth/nonce (unchanged logic; keep primary+verified requirement) ---
    app.openapi(
        {
            method: 'get',
            path: '/auth/nonce',
            tags: ['Auth'],
            request: { query: NonceQuerySchema },
            responses: {
                200: { description: 'Nonce generated', content: { 'application/json': { schema: NonceResponseSchema } } },
                400: { description: 'Invalid address', content: { 'application/json': { schema: ErrorResponseSchema } } },
                403: { description: 'Wallet not allowed', content: { 'application/json': { schema: ErrorResponseSchema } } },
            },
        },
        async (c) => {
            const { address: raw } = c.req.valid('query')
            const address = normaliseAddress(raw)

            const wallet = await db.query.wallets.findFirst({ where: eq(wallets.address, address) })
            if (!wallet || !wallet.isVerified || !wallet.isPrimary) {
                return c.json<ErrorResponse, 403>({ error: 'Wallet not allowed' }, 403)
            }

            const nonce = `Sign to login: ${randomUUID()} @ ${Date.now()}`
            const expiresAt = new Date(Date.now() + 5 * 60 * 1000)

            await db.insert(authNonces).values({
                walletAddress: address,
                nonce,
                message: nonce,
                expiresAt,
            })

            return c.json<NonceResponse, 200>({ address, nonce, expiresAt: expiresAt.toISOString() }, 200)
        },
    )

    // --- POST /auth/login (harden: sub = employeeId only) ---
    app.openapi(
        {
            method: 'post',
            path: '/auth/login',
            tags: ['Auth'],
            request: { body: { required: true, content: { 'application/json': { schema: LoginBodySchema } } } },
            responses: {
                200: { description: 'Login successful', content: { 'application/json': { schema: LoginResponseSchema } } },
                400: { description: 'Invalid payload', content: { 'application/json': { schema: ErrorResponseSchema } } },
                401: { description: 'Nonce missing or signature invalid', content: { 'application/json': { schema: ErrorResponseSchema } } },
                403: { description: 'Wallet not active', content: { 'application/json': { schema: ErrorResponseSchema } } },
                404: { description: 'Wallet not Registered', content: { 'application/json': { schema: ErrorResponseSchema } } },
                500: { description: 'Session build failed', content: { 'application/json': { schema: ErrorResponseSchema } } },
            },
        },
        async (c) => {
            const { address: raw, signature } = c.req.valid('json')
            const address = normaliseAddress(raw)
            const now = new Date()

            const nonce = await db
                .select()
                .from(authNonces)
                .where(and(eq(authNonces.walletAddress, address), isNull(authNonces.usedAt), gt(authNonces.expiresAt, now)))
                .orderBy(desc(authNonces.createdAt))
                .limit(1)
                .then((rows) => rows[0])

            if (!nonce) {
                return c.json<ErrorResponse, 401>({ error: 'Nonce missing or expired' }, 401)
            }

            const signatureValid = await verifyMessage({
                address: address as `0x${string}`,
                message: nonce.message,
                signature: signature as `0x${string}`,
            }).catch(() => false)

            if (!signatureValid) {
                return c.json<ErrorResponse, 401>({ error: 'Signature invalid' }, 401)
            }

            await db.update(authNonces).set({ usedAt: new Date() }).where(eq(authNonces.id, nonce.id))

            // Wallet must be verified + primary + linked to an ACTIVE employee
            const wallet = await db.query.wallets.findFirst({ where: eq(wallets.address, address) })
            if (!wallet || !wallet.isVerified || !wallet.isPrimary) {
                return c.json<ErrorResponse, 403>({ error: 'Wallet not active' }, 403)
            }
            if (!wallet.employeeId) {
                return c.json<ErrorResponse, 403>({ error: 'Wallet not linked to an employee' }, 403)
            }

            const emp = await db.query.employees.findFirst({
                where: eq(employees.id, wallet.employeeId),
                columns: { id: true, isActive: true },
            })
            if (!emp || !emp.isActive) {
                return c.json<ErrorResponse, 403>({ error: 'Employee inactive' }, 403)
            }

            const sessionUser = await buildSessionUser(emp.id, address)
            if (!sessionUser) {
                return c.json<ErrorResponse, 500>({ error: 'Unable to build session' }, 500)
            }

            // Force sub to employee id ONLY
            const token = await signJwt({ sub: emp.id, address })

            setCookie(c, COOKIE_NAME, token, {
                httpOnly: true,
                secure: USE_SECURE_COOKIE,
                sameSite: USE_SECURE_COOKIE ? 'none' : 'lax',
                path: '/',
                maxAge: 60 * 60 * 24,
            })

            return c.json<LoginResponse, 200>({ ok: true, user: sessionUser }, 200)
        },
    )

    // --- GET /auth/me (join employees -> departments; return name + department) ---
    app.openapi(
        {
            method: 'get',
            path: '/auth/me',
            tags: ['Auth'],
            responses: {
                200: { description: 'Session info', content: { 'application/json': { schema: SessionResponseSchema } } },
                401: { description: 'No session', content: { 'application/json': { schema: ErrorResponseSchema } } },
            },
        },
        async (c) => {
            const token = getCookie(c, COOKIE_NAME)
            if (!token) return c.json<ErrorResponse, 401>({ error: 'No session' }, 401)

            try {
                const payload = await verifyJwt<{ sub: string; address: string }>(token)

                const sessionUser = await buildSessionUser(payload.sub, payload.address)
                if (!sessionUser) return c.json<ErrorResponse, 401>({ error: 'Invalid session' }, 401)

                return c.json<SessionResponse, 200>({ user: sessionUser }, 200)
            } catch {
                return c.json<ErrorResponse, 401>({ error: 'Invalid session' }, 401)
            }
        },
    )

    // --- POST /auth/logout (unchanged) ---
    app.openapi(
        {
            method: 'post',
            path: '/auth/logout',
            tags: ['Auth'],
            responses: {
                200: { description: 'Logged out', content: { 'application/json': { schema: LogoutResponseSchema } } },
            },
        },
        async (c) => {
            deleteCookie(c, COOKIE_NAME, { path: '/' })
            return c.json<LogoutResponse, 200>({ ok: true }, 200)
        },
    )
}

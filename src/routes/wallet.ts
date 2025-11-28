import type { AuthVariables } from '../types/hono'
import { randomUUID } from 'node:crypto'

import { and, eq, ne } from 'drizzle-orm'
import type { InferSelectModel } from 'drizzle-orm'
import { OpenAPIHono } from '@hono/zod-openapi'
import { z } from '@hono/zod-openapi'
import { createPublicClient, formatUnits, getAddress, http, isAddress } from 'viem'

import { db } from '../db/db'
import { employees, wallets } from '../db/schema'
import { getEnv } from '../config/env'
import { cutiTokenAbi } from '../lib/abis/cutiToken'

type WalletRow = InferSelectModel<typeof wallets>

const WalletResponse = z.object({
    id: z.string().uuid(),
    employeeId: z.string().uuid(),
    address: z.string(),
    isPrimary: z.boolean(),
    isVerified: z.boolean(),
    nickname: z.string().nullable(),
    walletType: z.string().nullable(),
    lastUsedAt: z.string().datetime().nullable(),
    createdAt: z.string().datetime().nullable(),
    updatedAt: z.string().datetime().nullable(),
})

const WalletCreate = z
    .object({
        employeeId: z.string().uuid(),
        address: z.string().min(1),
        isPrimary: z.boolean().optional(),
        isVerified: z.boolean().optional(),
        nickname: z.string().optional(),
        walletType: z.string().optional(),
    })
    .openapi('WalletCreate')

const WalletUpdate = WalletCreate.partial().omit({ employeeId: true, address: true })

const env = getEnv()
const TOKEN_DECIMALS = 0
const TOKEN_SYMBOL = 'CUTI'
const CUTI_TOKEN_ADDRESS = (env.CUTI_TOKEN_ADDRESS || '0x5FbDB2315678afecb367f032d93F642f64180aa3') as `0x${string}`
const ANVIL_RPC = env.RPC_URL || 'http://127.0.0.1:8545'

const anvilClient = createPublicClient({
    transport: http(ANVIL_RPC),
})

const mapWallet = (row: WalletRow) => ({
    id: row.id,
    employeeId: row.employeeId,
    address: row.address,
    isPrimary: row.isPrimary ?? false,
    isVerified: row.isVerified ?? false,
    nickname: row.nickname,
    walletType: row.walletType,
    lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
    createdAt: row.createdAt ? row.createdAt.toISOString() : null,
    updatedAt: row.updatedAt ? row.updatedAt.toISOString() : null,
})

const WalletBalanceQuery = z.object({ address: z.string().min(1) })
const WalletBalanceResponse = z.object({
    address: z.string(),
    value: z.string(),
    decimals: z.literal(TOKEN_DECIMALS),
    symbol: z.literal(TOKEN_SYMBOL),
    formatted: z.string(),
})
const ErrorResponse = z.object({ error: z.string() })

export function registerWalletRoutes(app: OpenAPIHono<{ Variables: AuthVariables }>) {
    app.openapi(
        {
            method: 'get',
            path: '/wallets',
            tags: ['Wallets'],
            request: {
                query: z.object({ employeeId: z.string().uuid().optional() }),
            },
            responses: {
                200: {
                    description: 'Wallet list',
                    content: { 'application/json': { schema: WalletResponse.array() } },
                },
            },
        },
        async (c) => {
            const { employeeId } = c.req.valid('query')
            const rows = employeeId
                ? await db.select().from(wallets).where(eq(wallets.employeeId, employeeId))
                : await db.select().from(wallets)
            return c.json(rows.map(mapWallet))
        },
    )

    app.openapi(
        {
            method: 'post',
            path: '/wallets',
            tags: ['Wallets'],
            request: {
                body: {
                    required: true,
                    content: { 'application/json': { schema: WalletCreate } },
                },
            },
            responses: {
                201: { description: 'Created', content: { 'application/json': { schema: WalletResponse } } },
                404: { description: 'Employee not found' },
                409: { description: 'Address already exists' },
            },
        },
        async (c) => {
            const payload = WalletCreate.parse(await c.req.json())

            const [employee] = await db
                .select({ id: employees.id })
                .from(employees)
                .where(eq(employees.id, payload.employeeId))
            if (!employee) return c.json({ error: 'Employee not found' }, 404)

            const [existing] = await db
                .select({ id: wallets.id })
                .from(wallets)
                .where(eq(wallets.address, payload.address))
            if (existing) return c.json({ error: 'Wallet address already exists' }, 409)

            if (payload.isPrimary) {
                await db
                    .update(wallets)
                    .set({ isPrimary: false })
                    .where(eq(wallets.employeeId, payload.employeeId))
            }

            const [created] = await db
                .insert(wallets)
                .values({
                    id: randomUUID(),
                    employeeId: payload.employeeId,
                    address: payload.address,
                    isPrimary: payload.isPrimary ?? false,
                    isVerified: payload.isVerified ?? false,
                    nickname: payload.nickname ?? null,
                    walletType: payload.walletType ?? null,
                    lastUsedAt: new Date(),
                })
                .returning()

            return c.json(mapWallet(created), 201)
        },
    )

    app.openapi(
        {
            method: 'patch',
            path: '/wallets/{id}',
            tags: ['Wallets'],
            request: {
                params: z.object({ id: z.string().uuid() }),
                body: {
                    required: true,
                    content: { 'application/json': { schema: WalletUpdate } },
                },
            },
            responses: {
                200: { description: 'Updated', content: { 'application/json': { schema: WalletResponse } } },
                400: { description: 'No fields provided' },
                404: { description: 'Not found' },
            },
        },
        async (c) => {
            const { id } = c.req.valid('param')
            const payload = WalletUpdate.parse(await c.req.json())

            const entries = Object.entries(payload).filter(([, value]) => value !== undefined)
            if (!entries.length) return c.json({ error: 'No fields provided' }, 400)

            if (payload.isPrimary) {
                const [current] = await db.select().from(wallets).where(eq(wallets.id, id))
                if (!current) return c.json({ error: 'Wallet not found' }, 404)
                await db
                    .update(wallets)
                    .set({ isPrimary: false })
                    .where(and(eq(wallets.employeeId, current.employeeId), ne(wallets.id, id)))
            }

            const [updated] = await db
                .update(wallets)
                .set(Object.fromEntries(entries))
                .where(eq(wallets.id, id))
                .returning()

            if (!updated) return c.json({ error: 'Wallet not found' }, 404)
            return c.json(mapWallet(updated))
        },
    )

    app.openapi(
        {
            method: 'delete',
            path: '/wallets/{id}',
            tags: ['Wallets'],
            request: { params: z.object({ id: z.string().uuid() }) },
            responses: {
                204: { description: 'Deleted' },
                404: { description: 'Not found' },
            },
        },
        async (c) => {
            const { id } = c.req.valid('param')
            const [deleted] = await db.delete(wallets).where(eq(wallets.id, id)).returning()
            if (!deleted) return c.json({ error: 'Wallet not found' }, 404)
            return c.body(null, 204)
        },
    )

    const balanceCache = new Map<string, { data: any; timestamp: number }>();
    const CACHE_TTL = 10000; // 10 seconds - adjust as needed

    app.openapi(
        {
            method: 'get',
            path: '/wallet/balance',
            tags: ['Wallets'],
            request: {
                query: WalletBalanceQuery,
            },
            responses: {
                200: {
                    description: 'Wallet balance',
                    content: {
                        'application/json': { schema: WalletBalanceResponse },
                    },
                },
                400: {
                    description: 'Invalid address',
                    content: { 'application/json': { schema: ErrorResponse } },
                },
                502: {
                    description: 'Upstream RPC error',
                    content: { 'application/json': { schema: ErrorResponse } },
                },
            },
        },
        async (c) => {
            // Add cache headers for browser/CDN caching
            c.header('Cache-Control', 'public, max-age=5, stale-while-revalidate=30')

            const { address } = c.req.valid('query')
            const normalized = address.trim()

            // Validate and get checksum address in one step
            let checksum: string;
            try {
                checksum = getAddress(normalized);
            } catch {
                return c.json({ error: 'Alamat wallet tidak valid' }, 400)
            }

            if (!anvilClient) {
                return c.json({ error: 'Anvil RPC endpoint not configured' }, 502)
            }

            // Check cache first
            const cacheKey = `balance:${checksum.toLowerCase()}`;
            const cached = balanceCache.get(cacheKey);

            if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
                return c.json(cached.data, 200);
            }

            try {
                const balance = await anvilClient.readContract({
                    address: CUTI_TOKEN_ADDRESS,
                    abi: cutiTokenAbi,
                    functionName: 'balanceOf',
                    args: [checksum as `0x${string}`],
                }) as bigint
                const value = balance.toString()
                const formatted = formatUnits(balance, TOKEN_DECIMALS)

                const responseData = {
                    address: checksum.toLowerCase(),
                    value,
                    decimals: TOKEN_DECIMALS,
                    symbol: TOKEN_SYMBOL,
                    formatted,
                };

                // Store in cache
                balanceCache.set(cacheKey, {
                    data: responseData,
                    timestamp: Date.now()
                });

                // Optional: Clean up old cache entries periodically
                if (balanceCache.size > 1000) {
                    const now = Date.now();
                    for (const [key, entry] of balanceCache.entries()) {
                        if (now - entry.timestamp > CACHE_TTL) {
                            balanceCache.delete(key);
                        }
                    }
                }

                return c.json(responseData, 200)
            } catch (err) {
                const message = err instanceof Error ? err.message : String(err)
                console.error('[wallet/balance] RPC error:', err)
                return c.json({ error: message }, 502)
            }
        },
    )
}

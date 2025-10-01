import type { OpenAPIHono } from '@hono/zod-openapi'
import { z } from '@hono/zod-openapi'
import { db } from '../db/db'
import { employees } from '../db/schema'
import { eq } from 'drizzle-orm'

const Employee = z.object({
    id: z.uuid
})
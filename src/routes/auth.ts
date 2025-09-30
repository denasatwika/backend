import type { OpenAPIHono } from '@hono/zod-openapi'
import { z } from '@hono/zod-openapi'
import { db } from '../db/db'
import { users } from '../db/schema'
import { eq } from 'drizzle-orm'

const User = z.object({
    id: z.uuid
})
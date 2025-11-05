// src/db/db.ts
import { drizzle } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'
import { getEnv } from '../config/env'
import * as core from './schema'

const { DATABASE_URL } = getEnv()

export const pool = new Pool({
  connectionString: DATABASE_URL,
  max: 10,
  idleTimeoutMillis: 30000,
})

// Pass the merged schema so db.query.* is typed
export const db = drizzle(pool, {
  schema: { ...core },
  casing: 'snake_case',
})

export type DB = typeof db

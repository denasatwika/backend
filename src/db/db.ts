// src/db/db.ts
import { drizzle } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'
import * as core from './schema'          // employees, departments, etc.     // refresh_sessions, etc. if you have it

export const pool = new Pool({
    connectionString: process.env.DATABASE_URL!,
    max: 10,
    idleTimeoutMillis: 30000,
})

// Pass the merged schema so db.query.* is typed
export const db = drizzle(pool, {
    schema: { ...core },
    casing: 'snake_case',
})

export type DB = typeof db

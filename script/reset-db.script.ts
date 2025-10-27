#!/usr/bin/env bun
import { pool } from '../src/db/db'

type ResetMode = 'soft' | 'full'

const arg = Bun.argv[2]?.toLowerCase() ?? 'soft'
const mode: ResetMode = arg === 'full' ? 'full' : 'soft'

// soft mode: transactional tables only
const tablesSoft = [
  'approvals',
  'overtime_requests',
  'leave_requests',
  'user_sessions',
  'auth_nonces',
  'wallets',
  'department_approvers'
] as const

// full mode: transactional + master/reference tables for seed data
const tablesMaster = [
  'employees',
  'departments',
] as const

const tables = mode === 'full'
  ? [...tablesSoft, ...tablesMaster]
  : [...tablesSoft]

async function main() {
  if (tables.length === 0) {
    console.info('⚠️  No tables defined for reset.')
    return
  }

  const client = await pool.connect()

  try {
    await client.query('BEGIN')

    const truncateSql = `TRUNCATE TABLE ${tables.map((t) => `"${t}"`).join(', ')} RESTART IDENTITY CASCADE;`
    await client.query(truncateSql)

    await client.query('COMMIT')
    console.info(`✅ Reset (${mode}) done -> ${tables.join(', ')}`)
  } catch (error) {
    await client.query('ROLLBACK')
    console.error('❌ Reset failed:', error)
    process.exitCode = 1
  } finally {
    client.release()
    await pool.end()
  }
}

main()

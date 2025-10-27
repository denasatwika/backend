#!/usr/bin/env bun
import { pool } from '../src/db/db'

import { seedDepartments } from './seeder/departments'
import { seedEmployees } from './seeder/employees'
import { seedWallets } from './seeder/wallets'
import { seedRequestsAndApprovals } from './seeder/requests'
import { seedDepartmentApprovers } from './seeder/departmentApprovers'

async function main() {
  console.info('🚀 Starting data seeding...')

  await seedDepartments()
  await seedEmployees()
  await seedWallets()
  await seedDepartmentApprovers()
  // await seedRequestsAndApprovals()

  console.info('✅ Seeding completed successfully.')
}

main()
  .catch((error) => {
    console.error('❌ Seeder failed:', error)
    process.exitCode = 1
  })
  .finally(async () => {
    await pool.end()
  })

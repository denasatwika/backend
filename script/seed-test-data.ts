#!/usr/bin/env bun
/**
 * Seed Test Data for End-to-End Testing
 *
 * This script creates test employees with Anvil wallet addresses
 * so you can connect MetaMask and test the full leave request workflow.
 */

import { db } from '../src/db/db'
import { departments, employees, wallets, departmentApprovers } from '../src/db/schema'
import { eq } from 'drizzle-orm'

// Anvil test accounts (deterministic)
const ANVIL_ACCOUNTS = [
  {
    address: '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266',
    privateKey: '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80',
    name: 'Alice Employee',
    role: 'USER' as const,
    level: 'EMPLOYEE' as const,
  },
  {
    address: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8',
    privateKey: '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d',
    name: 'Bob Supervisor',
    role: 'APPROVER' as const,
    level: 'SUPERVISOR' as const,
  },
  {
    address: '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC',
    privateKey: '0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a',
    name: 'Carol Chief',
    role: 'APPROVER' as const,
    level: 'CHIEF' as const,
  },
  {
    address: '0x90F79bf6EB2c4f870365E785982E1f101E93b906',
    privateKey: '0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6',
    name: 'David HR',
    role: 'APPROVER' as const,
    level: 'HR' as const,
  },
  {
    address: '0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65',
    privateKey: '0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a',
    name: 'Eve Employee',
    role: 'USER' as const,
    level: 'EMPLOYEE' as const,
  },
]

async function main() {
  console.log('🌱 Seeding test data for end-to-end testing...\n')

  try {
    // 1. Create or get test department
    console.log('📁 Creating department...')
    let [department] = await db
      .select()
      .from(departments)
      .where(eq(departments.code, 'ENG'))
      .limit(1)

    if (!department) {
      ;[department] = await db
        .insert(departments)
        .values({
          name: 'Engineering',
          code: 'ENG',
          description: 'Test Engineering Department',
        })
        .returning()
      console.log(`  ✅ Created department: ${department.name} (${department.code})`)
    } else {
      console.log(`  ℹ️  Department already exists: ${department.name}`)
    }

    // 2. Create employees with wallet addresses
    console.log('\n👥 Creating test employees...')
    const createdEmployees = []

    for (const account of ANVIL_ACCOUNTS) {
      // Check if employee with this email exists
      const [existing] = await db
        .select()
        .from(employees)
        .where(eq(employees.email, `${account.name.toLowerCase().replace(' ', '.')}@test.com`))
        .limit(1)

      let employee
      if (existing) {
        console.log(`  ℹ️  Employee already exists: ${account.name}`)
        employee = existing
      } else {
        ;[employee] = await db
          .insert(employees)
          .values({
            fullName: account.name,
            email: `${account.name.toLowerCase().replace(' ', '.')}@test.com`,
            phone: `+621234567${ANVIL_ACCOUNTS.indexOf(account)}`,
            employmentType: 'FULL_TIME',
            level: account.level,
            role: account.role,
            departmentId: department.id,
            isActive: true,
          })
          .returning()
        console.log(`  ✅ Created employee: ${employee.fullName} (${employee.level})`)
      }

      // 3. Link wallet address
      const [existingWallet] = await db
        .select()
        .from(wallets)
        .where(eq(wallets.employeeId, employee.id))
        .limit(1)

      if (!existingWallet) {
        await db.insert(wallets).values({
          employeeId: employee.id,
          address: account.address.toLowerCase(),
          isPrimary: true,
          isVerified: true,
          nickname: `${account.name.split(' ')[0]}'s MetaMask`,
          walletType: 'metamask',
          lastUsedAt: new Date(),
        })
        console.log(`  ✅ Linked wallet: ${account.address}`)
      } else {
        console.log(`  ℹ️  Wallet already linked`)
      }

      createdEmployees.push({ employee, account })
    }

    // 4. Set up approval chain
    console.log('\n🔗 Setting up approval chain...')

    // Find approvers
    const supervisor = createdEmployees.find(e => e.account.level === 'SUPERVISOR')?.employee
    const chief = createdEmployees.find(e => e.account.level === 'CHIEF')?.employee
    const hr = createdEmployees.find(e => e.account.level === 'HR')?.employee

    if (!supervisor || !chief || !hr) {
      throw new Error('Missing required approvers')
    }

    const approverConfig = [
      { employeeId: supervisor.id, stage: 1, name: supervisor.fullName },
      { employeeId: chief.id, stage: 2, name: chief.fullName },
      { employeeId: hr.id, stage: 3, name: hr.fullName },
    ]

    for (const approver of approverConfig) {
      const [existing] = await db
        .select()
        .from(departmentApprovers)
        .where(eq(departmentApprovers.employeeId, approver.employeeId))
        .limit(1)

      if (!existing) {
        await db.insert(departmentApprovers).values({
          departmentId: department.id,
          employeeId: approver.employeeId,
          approverStage: approver.stage,
        })
        console.log(`  ✅ Added stage ${approver.stage} approver: ${approver.name}`)
      } else {
        console.log(`  ℹ️  Approver already configured: ${approver.name}`)
      }
    }

    // 5. Print summary
    console.log('\n✅ Test data seeded successfully!\n')
    console.log('━'.repeat(80))
    console.log('📊 SUMMARY')
    console.log('━'.repeat(80))
    console.log(`Department: ${department.name} (${department.code})`)
    console.log(`Employees: ${createdEmployees.length}`)
    console.log(`Approval Chain: Supervisor → Chief → HR\n`)

    console.log('👥 TEST ACCOUNTS')
    console.log('━'.repeat(80))
    for (const { employee, account } of createdEmployees) {
      console.log(`\n${employee.fullName} (${employee.level})`)
      console.log(`  Email:       ${employee.email}`)
      console.log(`  Address:     ${account.address}`)
      console.log(`  Private Key: ${account.privateKey}`)
    }

    console.log('\n━'.repeat(80))
    console.log('\n🎯 NEXT STEPS:')
    console.log('  1. Add Anvil network to MetaMask (http://127.0.0.1:8545, Chain ID 31337)')
    console.log('  2. Import one of the private keys above into MetaMask')
    console.log('  3. Start the frontend: cd MyBaliola/test-fe/my-baliola && npm run dev')
    console.log('  4. Connect wallet and submit a leave request!')
    console.log('\n')

  } catch (error) {
    console.error('❌ Error seeding data:', error)
    throw error
  }
}

main()
  .then(() => {
    console.log('✅ Seed completed successfully')
    process.exit(0)
  })
  .catch((error) => {
    console.error('❌ Seed failed:', error)
    process.exit(1)
  })

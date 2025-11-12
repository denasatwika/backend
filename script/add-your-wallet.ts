#!/usr/bin/env bun
/**
 * Add Your Personal Wallet for Testing
 *
 * This script adds your MetaMask wallet address to the database
 * so you can connect with your own wallet and test the flow.
 */

import { db } from '../src/db/db'
import { departments, employees, wallets } from '../src/db/schema'
import { eq } from 'drizzle-orm'

// 👇 PUT YOUR WALLET ADDRESS HERE
const YOUR_WALLET_ADDRESS = '0xf1b53f709a884ff6b5e3d85c24f569e16324cd41'
const YOUR_NAME = 'Alex Requester'
const YOUR_EMAIL = 'alex.requester@test.com'

async function main() {
  console.log('👤 Adding your wallet to the database...\n')

  try {
    // 1. Get or create department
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
          description: 'Engineering Department',
        })
        .returning()
      console.log(`✅ Created department: ${department.name}`)
    } else {
      console.log(`ℹ️  Using existing department: ${department.name}`)
    }

    // 2. Check if employee exists
    const [existing] = await db
      .select()
      .from(employees)
      .where(eq(employees.email, YOUR_EMAIL))
      .limit(1)

    let employee
    if (existing) {
      console.log(`ℹ️  Employee already exists: ${YOUR_NAME}`)
      employee = existing
    } else {
      // Create employee
      ;[employee] = await db
        .insert(employees)
        .values({
          fullName: YOUR_NAME,
          email: YOUR_EMAIL,
          phone: '+6281234567890',
          employmentType: 'FULL_TIME',
          level: 'EMPLOYEE',
          role: 'USER',
          departmentId: department.id,
          isActive: true,
        })
        .returning()
      console.log(`✅ Created employee: ${employee.fullName}`)
    }

    // 3. Link wallet
    const [existingWallet] = await db
      .select()
      .from(wallets)
      .where(eq(wallets.address, YOUR_WALLET_ADDRESS.toLowerCase()))
      .limit(1)

    if (existingWallet) {
      console.log(`ℹ️  Wallet already linked!`)
    } else {
      await db.insert(wallets).values({
        employeeId: employee.id,
        address: YOUR_WALLET_ADDRESS.toLowerCase(),
        isPrimary: true,
        isVerified: true,
        nickname: "My MetaMask",
        walletType: 'metamask',
        lastUsedAt: new Date(),
      })
      console.log(`✅ Linked wallet: ${YOUR_WALLET_ADDRESS}`)
    }

    console.log('\n━'.repeat(40))
    console.log('✅ SUCCESS! Your wallet is ready!')
    console.log('━'.repeat(40))
    console.log('\n👤 Your Account:')
    console.log(`   Name:    ${YOUR_NAME}`)
    console.log(`   Email:   ${YOUR_EMAIL}`)
    console.log(`   Address: ${YOUR_WALLET_ADDRESS}`)
    console.log(`   Role:    EMPLOYEE (can submit leave requests)`)
    console.log('\n🎯 Next Steps:')
    console.log('   1. Make sure Anvil is running with your address')
    console.log('   2. Connect MetaMask to Anvil Local network')
    console.log('   3. Use YOUR wallet address (not the test accounts)')
    console.log('   4. Submit a leave request!')
    console.log('\n⚠️  IMPORTANT:')
    console.log('   Your wallet needs ETH on Anvil Local to work.')
    console.log('   If you started Anvil fresh, your address might not have funds.')
    console.log('\n💡 Options:')
    console.log('   A) Use Anvil test accounts (recommended for testing)')
    console.log('   B) Start Anvil with your address funded:')
    console.log(`      anvil --accounts 1 --balance 10000`)
    console.log('   C) Transfer from Anvil test account to yours')
    console.log('')

  } catch (error) {
    console.error('❌ Error:', error)
    throw error
  }
}

main()
  .then(() => {
    console.log('✅ Done!')
    process.exit(0)
  })
  .catch((error) => {
    console.error('❌ Failed:', error)
    process.exit(1)
  })

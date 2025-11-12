// script/fix-wallet.script.ts
import { db } from '../src/db/db'
import { employees, wallets } from '../src/db/schema'
import { eq } from 'drizzle-orm'

const METAMASK_WALLET = '0x7fBeAb44Ec08bAC3b5efBd3876442668B497e9D3'

async function fixWallet() {
  console.log('Looking for employees...')

  // Find all employees
  const allEmployees = await db.select().from(employees)
  console.log(`Found ${allEmployees.length} employees:`)
  allEmployees.forEach(emp => {
    console.log(`  - ${emp.fullName} (${emp.email}) - ID: ${emp.id}`)
  })

  if (allEmployees.length === 0) {
    console.log('\nNo employees found! You need to seed the database first.')
    console.log('Run: bun run db:seed')
    process.exit(1)
  }

  // Use the first employee
  const employee = allEmployees[0]
  console.log(`\nUsing employee: ${employee.fullName} (${employee.email})`)

  // Check existing wallets
  const existingWallets = await db
    .select()
    .from(wallets)
    .where(eq(wallets.employeeId, employee.id))

  console.log(`\nFound ${existingWallets.length} existing wallet(s) for this employee`)

  // Delete all existing wallets for this employee
  if (existingWallets.length > 0) {
    await db
      .delete(wallets)
      .where(eq(wallets.employeeId, employee.id))
    console.log('Deleted existing wallets')
  }

  // Insert the MetaMask wallet as primary and verified
  const [newWallet] = await db
    .insert(wallets)
    .values({
      employeeId: employee.id,
      address: METAMASK_WALLET.toLowerCase(),
      isPrimary: true,
      isVerified: true,
      nickname: 'MetaMask Test Wallet',
      walletType: 'MetaMask',
    })
    .returning()

  console.log('\n✅ SUCCESS!')
  console.log(`Registered wallet: ${newWallet.address}`)
  console.log(`Employee: ${employee.fullName} (${employee.email})`)
  console.log(`\nYou can now login with this wallet address in MetaMask.`)

  process.exit(0)
}

fixWallet().catch((error) => {
  console.error('Error:', error)
  process.exit(1)
})

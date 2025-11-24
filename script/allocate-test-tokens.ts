import { CutiTokenClient } from '../src/lib/cutitoken-client'
import { getAddress } from 'viem'
import { db } from '../src/db/db'
import { employees, wallets } from '../src/db/schema'
import { eq } from 'drizzle-orm'

const CUTI_TOKEN_ADDRESS = process.env.CUTI_TOKEN_ADDRESS! as `0x${string}`

async function main() {
  const cutiClient = new CutiTokenClient(CUTI_TOKEN_ADDRESS)

  console.log('🎫 Allocating annual Cuti tokens to all employees...\n')

  // Get all employees with their primary wallet
  const allEmployees = await db
    .select({
      id: employees.id,
      fullName: employees.fullName,
      email: employees.email,
      level: employees.level,
    })
    .from(employees)

  const employeeAddresses: `0x${string}`[] = []
  const amounts: bigint[] = []

  for (const employee of allEmployees) {
    // Get primary wallet
    const [wallet] = await db
      .select()
      .from(wallets)
      .where(eq(wallets.employeeId, employee.id))
      .limit(1)

    if (!wallet) {
      console.log(`⚠️  ${employee.fullName} has no wallet, skipping...`)
      continue
    }

    // Allocate 12 tokens (12 days of annual leave)
    const tokenAmount = 12n
    employeeAddresses.push(getAddress(wallet.address) as `0x${string}`)
    amounts.push(tokenAmount)

    console.log(`📝 ${employee.fullName} (${employee.level})`)
    console.log(`   Wallet: ${wallet.address}`)
    console.log(`   Tokens: ${tokenAmount} CUTI\n`)
  }

  if (employeeAddresses.length === 0) {
    console.log('❌ No employees found to allocate tokens')
    return
  }

  // Batch allocate
  console.log(`🚀 Allocating tokens to ${employeeAddresses.length} employees...`)
  const txHash = await cutiClient.batchAllocateAnnualLeave(employeeAddresses, amounts)
  console.log(`📤 Transaction sent: ${txHash}`)

  // Wait for confirmation
  const receipt = await cutiClient.waitForReceipt(txHash)
  console.log(`✅ Transaction confirmed in block ${receipt.blockNumber}\n`)

  // Verify balances
  console.log('🔍 Verifying token balances:\n')
  for (let i = 0; i < employeeAddresses.length; i++) {
    const balance = await cutiClient.balanceOf(employeeAddresses[i])
    const employee = allEmployees[i]
    console.log(`${employee.fullName}: ${balance} CUTI tokens`)
  }

  console.log('\n✨ Token allocation complete!')
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error('Error:', error)
    process.exit(1)
  })

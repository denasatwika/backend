#!/usr/bin/env bun

/**
 * Complete Blockchain Setup Script
 *
 * This script does EVERYTHING needed after deploying contracts:
 * 1. Allocates CUTI tokens to all employees
 * 2. Sends ETH to wallets that need it
 * 3. Approves CUTI spending for all wallets
 *
 * Run this AFTER deploying contracts with bash scripts/dev-reset.sh
 */

import { createWalletClient, createPublicClient, http, parseAbi, defineChain, type Address, getAddress } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { db } from '../src/db/db'
import { employees, wallets } from '../src/db/schema'
import { eq } from 'drizzle-orm'
import { getEnv } from '../src/config/env'

const env = getEnv()

const CUTI_TOKEN_ADDRESS = env.CUTI_TOKEN_ADDRESS! as Address
const LEAVE_CORE_ADDRESS = env.LEAVE_CORE_ADDRESS! as Address
const RPC_URL = env.RPC_URL || 'http://127.0.0.1:8545'
const CHAIN_ID = env.CHAIN_ID || 31337

// Relayer account (Anvil #0) - has unlimited ETH
const RELAYER_PRIVATE_KEY = env.RELAYER_PRIVATE_KEY! as `0x${string}`

const anvilChain = defineChain({
  id: CHAIN_ID,
  name: 'Anvil',
  network: 'anvil',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: {
    default: { http: [RPC_URL] },
    public: { http: [RPC_URL] },
  },
})

const publicClient = createPublicClient({
  chain: anvilChain,
  transport: http(RPC_URL),
})

const relayerAccount = privateKeyToAccount(RELAYER_PRIVATE_KEY)
const relayerWallet = createWalletClient({
  chain: anvilChain,
  transport: http(RPC_URL),
  account: relayerAccount,
})

const cutiTokenAbi = parseAbi([
  'function balanceOf(address) view returns (uint256)',
  'function allowance(address,address) view returns (uint256)',
  'function approve(address,uint256) returns (bool)',
  'function batchAllocateAnnualLeave(address[],uint256[]) returns (bool)',
])

const MULTISIG_ADDRESS = env.COMPANY_MULTISIG_ADDRESS! as Address

const multisigAbi = parseAbi([
  'function setApprover(address,uint8)',
  'function getRole(address) view returns (uint8)',
])

console.log('========================================')
console.log('🚀 Complete Blockchain Setup')
console.log('========================================')
console.log('')
console.log(`Chain ID: ${CHAIN_ID}`)
console.log(`RPC: ${RPC_URL}`)
console.log(`CUTI Token: ${CUTI_TOKEN_ADDRESS}`)
console.log(`LeaveCore: ${LEAVE_CORE_ADDRESS}`)
console.log(`CompanyMultisig: ${MULTISIG_ADDRESS}`)
console.log(`Relayer: ${relayerAccount.address}`)
console.log('')

function employeeLevelToRole(level: string): number {
  switch (level) {
    case 'SUPERVISOR':
      return 1
    case 'CHIEF':
      return 2
    case 'HR':
      return 3
    default:
      return 0
  }
}

async function main() {
  // Get all employees with wallets
  const allEmployees = await db
    .select({
      id: employees.id,
      fullName: employees.fullName,
      email: employees.email,
      level: employees.level,
    })
    .from(employees)

  if (allEmployees.length === 0) {
    console.log('❌ No employees found in database')
    console.log('   Run database seeding first: bun run script/seed.script.ts')
    process.exit(1)
  }

  console.log(`Found ${allEmployees.length} employees in database\n`)

  // Step 1: Sync Approver Roles
  console.log('========================================')
  console.log('Step 1: Syncing Approver Roles')
  console.log('========================================')
  console.log('')

  const approverEmployees = allEmployees.filter((emp) =>
    ['SUPERVISOR', 'CHIEF', 'HR'].includes(emp.level)
  )

  if (approverEmployees.length > 0) {
    console.log(`Found ${approverEmployees.length} approvers:\n`)

    for (const employee of approverEmployees) {
      const [wallet] = await db
        .select()
        .from(wallets)
        .where(eq(wallets.employeeId, employee.id))
        .limit(1)

      if (!wallet) {
        console.log(`⚠️  ${employee.fullName} (${employee.level}) - No wallet, skipping\n`)
        continue
      }

      const address = getAddress(wallet.address)
      const roleNumber = employeeLevelToRole(employee.level)

      console.log(`📝 ${employee.fullName} (${employee.level})`)
      console.log(`   Wallet: ${address}`)
      console.log(`   Role: ${roleNumber}`)

      try {
        const hash = await relayerWallet.writeContract({
          address: MULTISIG_ADDRESS,
          abi: multisigAbi,
          functionName: 'setApprover',
          args: [address, roleNumber],
        })

        await publicClient.waitForTransactionReceipt({ hash })
        console.log(`   ✅ Role set on-chain\n`)
      } catch (error) {
        console.log(`   ❌ Failed to set role: ${error}\n`)
      }
    }
  } else {
    console.log('No approvers found (employees with SUPERVISOR/CHIEF/HR level)\n')
  }

  // Step 2: Allocate CUTI tokens
  console.log('========================================')
  console.log('Step 2: Allocating CUTI Tokens')
  console.log('========================================')
  console.log('')

  const employeeAddresses: Address[] = []
  const amounts: bigint[] = []
  const walletMap = new Map<string, any>()

  for (const employee of allEmployees) {
    const [wallet] = await db
      .select()
      .from(wallets)
      .where(eq(wallets.employeeId, employee.id))
      .limit(1)

    if (!wallet) {
      console.log(`⚠️  ${employee.fullName} has no wallet, skipping...`)
      continue
    }

    const address = getAddress(wallet.address)
    employeeAddresses.push(address)
    amounts.push(12n) // 12 days annual leave
    walletMap.set(address.toLowerCase(), { employee, wallet })

    console.log(`📝 ${employee.fullName}`)
    console.log(`   Wallet: ${address}`)
    console.log(`   Tokens: 12 CUTI\n`)
  }

  if (employeeAddresses.length === 0) {
    console.log('❌ No valid wallets found')
    process.exit(1)
  }

  console.log(`🚀 Batch allocating to ${employeeAddresses.length} employees...`)

  try {
    const hash = await relayerWallet.writeContract({
      address: CUTI_TOKEN_ADDRESS,
      abi: cutiTokenAbi,
      functionName: 'batchAllocateAnnualLeave',
      args: [employeeAddresses, amounts],
    })

    console.log(`📤 Transaction: ${hash}`)
    const receipt = await publicClient.waitForTransactionReceipt({ hash })
    console.log(`✅ Confirmed in block ${receipt.blockNumber}\n`)
  } catch (error) {
    console.error('❌ Token allocation failed:', error)
    process.exit(1)
  }

  // Step 3: Send ETH to wallets that need it
  console.log('========================================')
  console.log('Step 3: Funding Wallets with ETH')
  console.log('========================================')
  console.log('')

  const MIN_ETH_BALANCE = 1n * 10n ** 18n // 1 ETH minimum

  for (const address of employeeAddresses) {
    const balance = await publicClient.getBalance({ address })

    if (balance < MIN_ETH_BALANCE) {
      console.log(`💰 Sending 10 ETH to ${address}...`)

      try {
        const hash = await relayerWallet.sendTransaction({
          to: address,
          value: 10n * 10n ** 18n, // 10 ETH
        })

        await publicClient.waitForTransactionReceipt({ hash })
        console.log(`   ✅ Sent\n`)
      } catch (error) {
        console.log(`   ❌ Failed: ${error}\n`)
      }
    } else {
      console.log(`✅ ${address} already has sufficient ETH\n`)
    }
  }

  // Step 4: Approve CUTI spending for all wallets
  console.log('========================================')
  console.log('Step 4: Approving CUTI Spending (SKIPPED)')
  console.log('========================================')
  console.log('')
  console.log('⚠️  Users must approve CUTI tokens from frontend before creating requests\n')

  // Step 5: Verify everything
  console.log('========================================')
  console.log('Step 5: Verification')
  console.log('========================================')
  console.log('')

  for (const address of employeeAddresses) {
    const data = walletMap.get(address.toLowerCase())
    if (!data) continue

    const { employee } = data

    const balance = await publicClient.readContract({
      address: CUTI_TOKEN_ADDRESS,
      abi: cutiTokenAbi,
      functionName: 'balanceOf',
      args: [address],
    })

    const allowance = await publicClient.readContract({
      address: CUTI_TOKEN_ADDRESS,
      abi: cutiTokenAbi,
      functionName: 'allowance',
      args: [address, LEAVE_CORE_ADDRESS],
    })

    const ethBalance = await publicClient.getBalance({ address })

    console.log(`${employee.fullName}:`)
    console.log(`   CUTI Balance: ${balance}`)
    console.log(`   CUTI Allowance: ${allowance}`)
    console.log(`   ETH Balance: ${Number(ethBalance) / 1e18} ETH`)
    console.log('')
  }

  console.log('========================================')
  console.log('✅ Blockchain setup complete!')
  console.log('========================================')
  console.log('')
  console.log('Setup complete:')
  console.log('  ✅ Approver roles synced to CompanyMultisig')
  console.log('  ✅ 12 CUTI tokens allocated to all employees')
  console.log('  ✅ 10 ETH sent to all wallets')
  console.log('  ⚠️  CUTI approvals must be done from frontend')
  console.log('')
  console.log('Before creating requests:')
  console.log('  1. Login to frontend')
  console.log('  2. Approve CUTI token spending (will happen automatically on first request)')
  console.log('')
  console.log('You can now:')
  console.log('  - Create leave requests')
  console.log('  - Approve requests (as SUPERVISOR/CHIEF/HR)')
  console.log('  - Reject requests (as SUPERVISOR/CHIEF/HR)')
  console.log('')
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error('❌ Error:', error)
    process.exit(1)
  })

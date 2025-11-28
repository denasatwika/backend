#!/usr/bin/env bun

/**
 * Batch approve LeaveCore contract to spend CUTI tokens for all employees
 * This script uses employee private keys to approve on their behalf (FOR TESTING ONLY)
 */

import { createWalletClient, createPublicClient, http, parseAbi, defineChain, type Address } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { db } from '../src/db/db'
import { employees, wallets } from '../src/db/schema'
import { eq } from 'drizzle-orm'

const CUTI_TOKEN_ADDRESS = process.env.CUTI_TOKEN_ADDRESS! as Address
const LEAVE_CORE_ADDRESS = process.env.LEAVE_CORE_ADDRESS! as Address
const RPC_URL = process.env.RPC_URL || 'http://127.0.0.1:8545'
const CHAIN_ID = Number(process.env.CHAIN_ID || 31337)

// Define anvil chain
const anvilChain = defineChain({
  id: CHAIN_ID,
  name: 'Anvil',
  network: 'anvil',
  nativeCurrency: {
    name: 'Ether',
    symbol: 'ETH',
    decimals: 18,
  },
  rpcUrls: {
    default: { http: [RPC_URL] },
    public: { http: [RPC_URL] },
  },
})

if (!CUTI_TOKEN_ADDRESS) {
  console.error('❌ CUTI_TOKEN_ADDRESS not set in environment')
  process.exit(1)
}

if (!LEAVE_CORE_ADDRESS) {
  console.error('❌ LEAVE_CORE_ADDRESS not set in environment')
  process.exit(1)
}

const publicClient = createPublicClient({
  chain: anvilChain,
  transport: http(RPC_URL),
})

const cutiTokenAbi = parseAbi([
  'function approve(address spender, uint256 amount) returns (bool)',
  'function allowance(address owner, address spender) view returns (uint256)',
  'function balanceOf(address account) view returns (uint256)',
])

// Anvil test accounts (accounts #1-19)
const TEST_PRIVATE_KEYS = [
  '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d', // Account #1
  '0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a', // Account #2
  '0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6', // Account #3
  '0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a', // Account #4
  '0x8b3a350cf5c34c9194ca85829a2df0ec3153be0318b5e2d3348e872092edffba', // Account #5
  '0x92db14e403b83dfe3df233f83dfa3a0d7096f21ca9b0d6d6b8d88b2b4ec1564e', // Account #6
  '0x4bbbf85ce3377467afe5d46f804f221813b2bb87f24d81f60f1fcdbf7cbf4356', // Account #7
  '0xdbda1821b80551c9d65939329250298aa3472ba22feea921c0cf5d620ea67b97', // Account #8
  '0x2a871d0798f97d79848a013d4936a73bf4cc922c825d33c1cf7073dff6d409c6', // Account #9
  '0xf214f2b2cd398c806f84e317254e0f0b801d0643303237d97a22a48e01628897', // Account #10
]

async function main() {
  console.log('🎫 Batch approving CUTI tokens for all employees...\n')
  console.log(`   CUTI Token: ${CUTI_TOKEN_ADDRESS}`)
  console.log(`   LeaveCore: ${LEAVE_CORE_ADDRESS}\n`)

  // Get all employees with their wallets
  const allEmployees = await db
    .select({
      id: employees.id,
      fullName: employees.fullName,
      email: employees.email,
      level: employees.level,
    })
    .from(employees)

  let successCount = 0
  let alreadyApprovedCount = 0
  const APPROVE_AMOUNT = BigInt(1000) // Approve 1000 tokens (plenty for testing)

  for (let i = 0; i < allEmployees.length; i++) {
    const employee = allEmployees[i]

    // Get employee's primary wallet
    const [wallet] = await db
      .select()
      .from(wallets)
      .where(eq(wallets.employeeId, employee.id))
      .limit(1)

    if (!wallet) {
      console.log(`⚠️  ${employee.fullName} has no wallet, skipping...`)
      continue
    }

    const employeeAddress = wallet.address as Address

    // Check current balance
    const balance = await publicClient.readContract({
      address: CUTI_TOKEN_ADDRESS,
      abi: cutiTokenAbi,
      functionName: 'balanceOf',
      args: [employeeAddress],
    })

    // Check current allowance
    const currentAllowance = await publicClient.readContract({
      address: CUTI_TOKEN_ADDRESS,
      abi: cutiTokenAbi,
      functionName: 'allowance',
      args: [employeeAddress, LEAVE_CORE_ADDRESS],
    })

    console.log(`📝 ${employee.fullName} (${employee.level})`)
    console.log(`   Wallet: ${employeeAddress}`)
    console.log(`   Balance: ${balance} CUTI`)
    console.log(`   Current allowance: ${currentAllowance} CUTI`)

    if (currentAllowance >= APPROVE_AMOUNT) {
      console.log(`   ✅ Already approved!\n`)
      alreadyApprovedCount++
      continue
    }

    // Use test private key for this wallet (FOR TESTING ONLY!)
    if (i >= TEST_PRIVATE_KEYS.length) {
      console.log(`   ⚠️  No test private key available, skipping...\n`)
      continue
    }

    const account = privateKeyToAccount(TEST_PRIVATE_KEYS[i] as `0x${string}`)
    const walletClient = createWalletClient({
      chain: anvilChain,
      transport: http(RPC_URL),
      account,
    })

    try {
      // Approve LeaveCore to spend tokens
      const hash = await walletClient.writeContract({
        address: CUTI_TOKEN_ADDRESS,
        abi: cutiTokenAbi,
        functionName: 'approve',
        args: [LEAVE_CORE_ADDRESS, APPROVE_AMOUNT],
      })

      console.log(`   📤 Approval transaction: ${hash}`)

      // Wait for confirmation
      const receipt = await publicClient.waitForTransactionReceipt({ hash })
      console.log(`   ✅ Approved ${APPROVE_AMOUNT} CUTI tokens (block ${receipt.blockNumber})\n`)
      successCount++
    } catch (error) {
      console.log(`   ❌ Failed to approve: ${error}\n`)
    }
  }

  console.log('═══════════════════════════════════════════════')
  console.log(`✨ Batch approval complete!`)
  console.log(`   Newly approved: ${successCount}`)
  console.log(`   Already approved: ${alreadyApprovedCount}`)
  console.log(`   Total: ${successCount + alreadyApprovedCount}/${allEmployees.length}`)
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error('❌ Error:', error)
    process.exit(1)
  })

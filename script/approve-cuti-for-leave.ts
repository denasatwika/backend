#!/usr/bin/env bun

/**
 * Approve LeaveCore contract to spend CUTI tokens for a user
 * Usage: bun run script/approve-cuti-for-leave.ts <employeeAddress> <amount>
 */

import { createWalletClient, createPublicClient, http, parseAbi } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { anvilLocal } from '../src/lib/chain/anvil-chain'
import { getEnv } from '../src/config/env'

const env = getEnv()

if (!env.CUTI_TOKEN_ADDRESS) {
  console.error('❌ CUTI_TOKEN_ADDRESS not set in environment')
  process.exit(1)
}

if (!env.LEAVE_CORE_ADDRESS) {
  console.error('❌ LEAVE_CORE_ADDRESS not set in environment')
  process.exit(1)
}

const employeeAddress = process.argv[2] as `0x${string}` | undefined
const amount = process.argv[3] ? BigInt(process.argv[3]) : BigInt(100) // Default: approve 100 tokens

if (!employeeAddress) {
  console.error('❌ Usage: bun run script/approve-cuti-for-leave.ts <employeeAddress> [amount]')
  console.error('   Example: bun run script/approve-cuti-for-leave.ts 0xf1b53f709A884fF6b5E3d85C24F569E16324CD41 100')
  process.exit(1)
}

// Use admin account to execute (in real scenario, each user would approve from their own wallet)
const ADMIN_PRIVATE_KEY = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80' // Anvil account #0
const adminAccount = privateKeyToAccount(ADMIN_PRIVATE_KEY)

const publicClient = createPublicClient({
  chain: anvilLocal,
  transport: http(anvilLocal.rpcUrls.default.http[0]),
})

const walletClient = createWalletClient({
  chain: anvilLocal,
  transport: http(anvilLocal.rpcUrls.default.http[0]),
  account: adminAccount,
})

const cutiTokenAbi = parseAbi([
  'function approve(address spender, uint256 amount) returns (bool)',
  'function allowance(address owner, address spender) view returns (uint256)',
  'function balanceOf(address account) view returns (uint256)',
])

async function main() {
  console.log('🔍 Checking CUTI token status...')
  console.log(`   Employee: ${employeeAddress}`)
  console.log(`   CUTI Token: ${env.CUTI_TOKEN_ADDRESS}`)
  console.log(`   LeaveCore: ${env.LEAVE_CORE_ADDRESS}`)

  // Check current balance
  const balance = await publicClient.readContract({
    address: env.CUTI_TOKEN_ADDRESS,
    abi: cutiTokenAbi,
    functionName: 'balanceOf',
    args: [employeeAddress],
  })

  console.log(`\n💰 Current CUTI balance: ${balance} tokens`)

  // Check current allowance
  const currentAllowance = await publicClient.readContract({
    address: env.CUTI_TOKEN_ADDRESS,
    abi: cutiTokenAbi,
    functionName: 'allowance',
    args: [employeeAddress, env.LEAVE_CORE_ADDRESS],
  })

  console.log(`📋 Current allowance for LeaveCore: ${currentAllowance} tokens`)

  if (currentAllowance >= amount) {
    console.log(`\n✅ Already approved! LeaveCore can spend up to ${currentAllowance} tokens`)
    return
  }

  console.log(`\n⚠️  Need to approve ${amount} tokens for LeaveCore`)
  console.log('❌ ERROR: This script cannot approve on behalf of the employee')
  console.log('\n📝 The employee must approve from their own wallet. Options:')
  console.log('   1. Use cast: cast send <CUTI_TOKEN> "approve(address,uint256)" <LEAVE_CORE> <AMOUNT> --private-key <EMPLOYEE_KEY>')
  console.log(`   2. Use frontend: Add an approval button before submitting leave request`)
  console.log(`   3. Manual cast command:`)
  console.log(`      cast send ${env.CUTI_TOKEN_ADDRESS} "approve(address,uint256)" ${env.LEAVE_CORE_ADDRESS} ${amount} --private-key <YOUR_PRIVATE_KEY> --rpc-url http://127.0.0.1:8545`)
  console.log('\n💡 For testing with Anvil account #2 (0xf1b53f709A884fF6b5E3d85C24F569E16324CD41):')
  console.log(`   cast send ${env.CUTI_TOKEN_ADDRESS} "approve(address,uint256)" ${env.LEAVE_CORE_ADDRESS} 100 --private-key 0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a --rpc-url http://127.0.0.1:8545`)
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error('❌ Error:', error)
    process.exit(1)
  })

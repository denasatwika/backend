// script/sync-approvers-from-employees.ts
import { createWalletClient, createPublicClient, http, defineChain, parseAbi } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { eq, inArray } from 'drizzle-orm'
import { getForwarderConfig } from '../src/config/forwarder'
import { db } from '../src/db/db'
import { employees, wallets } from '../src/db/schema'

const MULTISIG_ABI = parseAbi([
  'function setApprover(address account, uint8 role) external',
  'function getRole(address account) external view returns (uint8)',
])

// Map employee_level to contract role number
function employeeLevelToRole(level: string): number {
  switch (level) {
    case 'SUPERVISOR':
      return 1
    case 'CHIEF':
      return 2
    case 'HR':
      return 3
    default:
      return 0 // NONE
  }
}

function roleNumberToName(role: number): string {
  switch (role) {
    case 1:
      return 'SUPERVISOR'
    case 2:
      return 'CHIEF'
    case 3:
      return 'HR'
    default:
      return 'NONE'
  }
}

async function syncApproversFromEmployees() {
  console.log('Syncing approvers from employees table to CompanyMultisig contract...\n')

  const config = getForwarderConfig()
  const chain = defineChain({
    id: config.chainId,
    name: 'Anvil',
    network: 'anvil',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: {
      default: { http: [config.rpcUrl] },
      public: { http: [config.rpcUrl] },
    },
  })

  const account = privateKeyToAccount(config.relayerPrivateKey)
  const walletClient = createWalletClient({
    account,
    chain,
    transport: http(config.rpcUrl),
  })

  const publicClient = createPublicClient({
    chain,
    transport: http(config.rpcUrl),
  })

  console.log('Admin account:', account.address)
  console.log('CompanyMultisig address:', config.companyMultisigAddress)
  console.log('')

  // Find all employees with approver levels
  const approverEmployees = await db
    .select()
    .from(employees)
    .where(inArray(employees.level, ['SUPERVISOR', 'CHIEF', 'HR']))

  if (approverEmployees.length === 0) {
    console.log('❌ No employees found with SUPERVISOR, CHIEF, or HR level')
    process.exit(1)
  }

  console.log(`Found ${approverEmployees.length} employees with approver levels:\n`)

  for (const emp of approverEmployees) {
    // Find primary wallet for this employee
    const [primaryWallet] = await db
      .select()
      .from(wallets)
      .where(
        inArray(wallets.employeeId, [emp.id])
      )
      .limit(1)

    if (!primaryWallet) {
      console.log(`⚠️  ${emp.fullName} (${emp.level}) - No wallet found, skipping`)
      continue
    }

    const roleNumber = employeeLevelToRole(emp.level)

    console.log(`Setting up: ${emp.fullName}`)
    console.log(`  Email: ${emp.email}`)
    console.log(`  Level: ${emp.level}`)
    console.log(`  Wallet: ${primaryWallet.address}`)
    console.log(`  Role: ${roleNumber} (${roleNumberToName(roleNumber)})`)

    try {
      const txHash = await walletClient.writeContract({
        address: config.companyMultisigAddress,
        abi: MULTISIG_ABI,
        functionName: 'setApprover',
        args: [primaryWallet.address as `0x${string}`, roleNumber],
      })

      console.log(`  ✅ Transaction sent: ${txHash}`)

      const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash })
      console.log(`  ✅ Transaction mined in block ${receipt.blockNumber}`)
      console.log('')
    } catch (error) {
      console.error(`  ❌ Error setting approver:`, error)
      throw error
    }
  }

  console.log('✅ All approvers synced successfully!')
  console.log('\nApprovers can now sign approval transactions.')

  process.exit(0)
}

syncApproversFromEmployees().catch((error) => {
  console.error('Error:', error)
  process.exit(1)
})

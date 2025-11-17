// script/setup-approvers.ts
import { createWalletClient, createPublicClient, http, defineChain, parseAbi } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { getForwarderConfig } from '../src/config/forwarder'

const MULTISIG_ABI = parseAbi([
  'function setApprover(address account, uint8 role) external',
  'function getRole(address account) external view returns (uint8)',
])

// Anvil test accounts
const APPROVERS = [
  {
    address: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8',
    role: 1, // SUPERVISOR
    name: 'Account #1 - SUPERVISOR',
  },
  {
    address: '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC',
    role: 2, // CHIEF
    name: 'Account #2 - CHIEF',
  },
  {
    address: '0x90F79bf6EB2c4f870365E785982E1f101E93b906',
    role: 3, // HR
    name: 'Account #3 - HR',
  },
]

async function setupApprovers() {
  console.log('Setting up approvers on CompanyMultisig contract...\n')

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

  for (const approver of APPROVERS) {
    console.log(`Setting up ${approver.name}...`)
    console.log(`  Address: ${approver.address}`)
    console.log(`  Role: ${approver.role}`)

    try {
      const txHash = await walletClient.writeContract({
        address: config.companyMultisigAddress,
        abi: MULTISIG_ABI,
        functionName: 'setApprover',
        args: [approver.address as `0x${string}`, approver.role],
      })

      console.log(`  ✅ Transaction sent: ${txHash}`)

      // Wait for transaction to be mined
      const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash })
      console.log(`  ✅ Transaction mined in block ${receipt.blockNumber}`)
      console.log('')
    } catch (error) {
      console.error(`  ❌ Error setting approver:`, error)
      throw error
    }
  }

  console.log('✅ All approvers set up successfully!')
  console.log('\nApprovers can now sign approval transactions.')

  process.exit(0)
}

setupApprovers().catch((error) => {
  console.error('Error:', error)
  process.exit(1)
})

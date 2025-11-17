import { createPublicClient, http, parseAbi, type Address, type Hex } from 'viem'
import { foundry } from 'viem/chains'

const FORWARDER_ADDRESS = '0x5FbDB2315678afecb367f032d93F642f64180aa3'
const LEAVE_CORE_ADDRESS = '0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512'
const COMPANY_MULTISIG_ADDRESS = '0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0'

const LEAVE_CORE_ABI = parseAbi([
  'event RequestCreated(bytes32 indexed requestId, address indexed requester, bytes32 docHash, uint256 createdAt)',
  'event RequestApproved(bytes32 indexed requestId)',
  'event RequestRejected(bytes32 indexed requestId, string reason)',
  'event RequestExecuted(bytes32 indexed requestId, uint256 executedAt)',
  'function getRequest(bytes32 requestId) view returns (address, bytes32, uint8, uint256, uint256)',
])

const MULTISIG_ABI = parseAbi([
  'event ApprovalCollected(bytes32 indexed requestId, address indexed signer, uint8 indexed role, uint32 approvalCount)',
  'event ThresholdReached(bytes32 indexed requestId)',
  'event ApprovalExecuted(bytes32 indexed requestId)',
  'function getRequestState(bytes32 requestId) view returns (uint32 approvalCount, bool thresholdReached, bool rejected, bool executed)',
  'function hasApproved(bytes32 requestId, address signer) view returns (bool)',
])

const FORWARDER_ABI = parseAbi([
  'event MetaTxExecuted(address indexed relayer, address indexed signer, bytes4 indexed selector)',
  'function getNonce(address from) view returns (uint256)',
])

const publicClient = createPublicClient({
  chain: foundry,
  transport: http('http://127.0.0.1:8545'),
})

async function main() {
  const args = process.argv.slice(2)
  const command = args[0]

  switch (command) {
    case 'latest-block':
      await showLatestBlock()
      break
    case 'tx':
      if (!args[1]) {
        console.error('Usage: bun inspect-blockchain.ts tx <txHash>')
        process.exit(1)
      }
      await showTransaction(args[1] as Hex)
      break
    case 'request':
      if (!args[1]) {
        console.error('Usage: bun inspect-blockchain.ts request <requestId>')
        process.exit(1)
      }
      await showRequest(args[1] as Hex)
      break
    case 'events':
      await showRecentEvents(args[1] ? parseInt(args[1]) : 100)
      break
    case 'nonce':
      if (!args[1]) {
        console.error('Usage: bun inspect-blockchain.ts nonce <address>')
        process.exit(1)
      }
      await showNonce(args[1] as Address)
      break
    case 'all-requests':
      await showAllRequests()
      break
    default:
      console.log(`
Blockchain Inspector for MyBaliola

Usage:
  bun inspect-blockchain.ts <command> [args]

Commands:
  latest-block              Show the latest block number
  tx <txHash>               Show transaction details
  request <requestId>       Show leave request details
  events [blocks]           Show recent events (default: last 100 blocks)
  nonce <address>           Show forwarder nonce for an address
  all-requests              Show all leave requests (from events)

Examples:
  bun inspect-blockchain.ts latest-block
  bun inspect-blockchain.ts tx 0x123...
  bun inspect-blockchain.ts request 0xabc...
  bun inspect-blockchain.ts events 50
  bun inspect-blockchain.ts nonce 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266
`)
  }
}

async function showLatestBlock() {
  const blockNumber = await publicClient.getBlockNumber()
  console.log(`\n📦 Latest Block: ${blockNumber}\n`)
}

async function showTransaction(txHash: Hex) {
  console.log(`\n🔍 Transaction: ${txHash}\n`)

  const tx = await publicClient.getTransaction({ hash: txHash })
  const receipt = await publicClient.getTransactionReceipt({ hash: txHash })

  console.log('From:', tx.from)
  console.log('To:', tx.to)
  console.log('Value:', tx.value.toString())
  console.log('Gas Used:', receipt.gasUsed.toString())
  console.log('Status:', receipt.status === 'success' ? '✅ Success' : '❌ Failed')
  console.log('Block:', receipt.blockNumber.toString())
  console.log('\nLogs:')

  for (const log of receipt.logs) {
    console.log(`  - Address: ${log.address}`)
    console.log(`    Topics: ${log.topics.join(', ')}`)
    console.log(`    Data: ${log.data}`)
  }

  // Try to decode events
  if (receipt.logs.length > 0) {
    console.log('\n📋 Decoded Events:')
    await decodeEvents(receipt.logs)
  }
}

async function showRequest(requestId: Hex) {
  console.log(`\n📄 Leave Request: ${requestId}\n`)

  try {
    const request = await publicClient.readContract({
      address: LEAVE_CORE_ADDRESS,
      abi: LEAVE_CORE_ABI,
      functionName: 'getRequest',
      args: [requestId],
    })

    const [requester, docHash, status, createdAt, executedAt] = request

    const statusNames = ['NONE', 'CREATED', 'PARTIALLY_APPROVED', 'APPROVED', 'EXECUTED', 'REJECTED']

    console.log('Requester:', requester)
    console.log('DocHash:', docHash)
    console.log('Status:', statusNames[status] || `Unknown(${status})`)
    console.log('Created At:', new Date(Number(createdAt) * 1000).toLocaleString())
    if (executedAt > 0n) {
      console.log('Executed At:', new Date(Number(executedAt) * 1000).toLocaleString())
    }

    // Get multisig state
    const multisigState = await publicClient.readContract({
      address: COMPANY_MULTISIG_ADDRESS,
      abi: MULTISIG_ABI,
      functionName: 'getRequestState',
      args: [requestId],
    })

    const [approvalCount, thresholdReached, rejected, executed] = multisigState

    console.log('\n🔐 Multisig State:')
    console.log('Approvals:', approvalCount.toString())
    console.log('Threshold Reached:', thresholdReached ? '✅ Yes' : '❌ No')
    console.log('Rejected:', rejected ? '❌ Yes' : '✅ No')
    console.log('Executed:', executed ? '✅ Yes' : '❌ No')

  } catch (error) {
    console.error('❌ Error fetching request:', error)
  }
}

async function showRecentEvents(blocks: number = 100) {
  const latestBlock = await publicClient.getBlockNumber()
  const fromBlock = latestBlock > BigInt(blocks) ? latestBlock - BigInt(blocks) : 0n

  console.log(`\n📅 Events from block ${fromBlock} to ${latestBlock}\n`)

  // Get LeaveCore events
  const leaveCoreEvents = await publicClient.getLogs({
    address: LEAVE_CORE_ADDRESS,
    fromBlock,
    toBlock: latestBlock,
  })

  // Get Multisig events
  const multisigEvents = await publicClient.getLogs({
    address: COMPANY_MULTISIG_ADDRESS,
    fromBlock,
    toBlock: latestBlock,
  })

  // Get Forwarder events
  const forwarderEvents = await publicClient.getLogs({
    address: FORWARDER_ADDRESS,
    fromBlock,
    toBlock: latestBlock,
  })

  const allEvents = [...leaveCoreEvents, ...multisigEvents, ...forwarderEvents].sort(
    (a, b) => Number(a.blockNumber) - Number(b.blockNumber)
  )

  console.log(`Found ${allEvents.length} events\n`)

  await decodeEvents(allEvents)
}

async function decodeEvents(logs: any[]) {
  for (const log of logs) {
    try {
      if (log.address.toLowerCase() === LEAVE_CORE_ADDRESS.toLowerCase()) {
        // Decode LeaveCore events
        const topics = log.topics[0]

        if (topics === '0x8e5b60dd8c7c1e2f3b5b5e8d5e5c9e9a7e5d5e5d5e5d5e5d5e5d5e5d5e5d5e5d') { // RequestCreated
          console.log(`  📝 RequestCreated (Block ${log.blockNumber})`)
          console.log(`     RequestID: ${log.topics[1]}`)
          console.log(`     Requester: ${log.topics[2]}`)
        } else if (topics) {
          console.log(`  📋 LeaveCore Event (Block ${log.blockNumber})`)
          console.log(`     Topic: ${topics}`)
        }
      } else if (log.address.toLowerCase() === COMPANY_MULTISIG_ADDRESS.toLowerCase()) {
        console.log(`  🔐 Multisig Event (Block ${log.blockNumber})`)
        console.log(`     Topic: ${log.topics[0]}`)
      } else if (log.address.toLowerCase() === FORWARDER_ADDRESS.toLowerCase()) {
        console.log(`  🚀 Forwarder Event (Block ${log.blockNumber})`)
        console.log(`     Topic: ${log.topics[0]}`)
      }
    } catch (error) {
      console.log(`  ⚠️  Unknown Event (Block ${log.blockNumber})`)
      console.log(`     Address: ${log.address}`)
    }
  }
}

async function showNonce(address: Address) {
  const nonce = await publicClient.readContract({
    address: FORWARDER_ADDRESS,
    abi: FORWARDER_ABI,
    functionName: 'getNonce',
    args: [address],
  })

  console.log(`\n🔢 Forwarder Nonce for ${address}: ${nonce}\n`)
}

async function showAllRequests() {
  console.log('\n📚 All Leave Requests (from RequestCreated events)\n')

  const events = await publicClient.getLogs({
    address: LEAVE_CORE_ADDRESS,
    event: {
      type: 'event',
      name: 'RequestCreated',
      inputs: [
        { type: 'bytes32', indexed: true, name: 'requestId' },
        { type: 'address', indexed: true, name: 'requester' },
        { type: 'bytes32', indexed: false, name: 'docHash' },
        { type: 'uint256', indexed: false, name: 'createdAt' },
      ],
    },
    fromBlock: 0n,
  })

  console.log(`Found ${events.length} requests\n`)

  for (const event of events) {
    const requestId = event.topics[1] as Hex
    console.log(`📄 Request ID: ${requestId}`)
    console.log(`   Block: ${event.blockNumber}`)

    // Fetch current state
    try {
      const request = await publicClient.readContract({
        address: LEAVE_CORE_ADDRESS,
        abi: LEAVE_CORE_ABI,
        functionName: 'getRequest',
        args: [requestId],
      })

      const statusNames = ['NONE', 'CREATED', 'PARTIALLY_APPROVED', 'APPROVED', 'EXECUTED', 'REJECTED']
      console.log(`   Status: ${statusNames[request[2]]}`)
    } catch (error) {
      console.log(`   Status: Unknown`)
    }
    console.log()
  }
}

main().catch(console.error)

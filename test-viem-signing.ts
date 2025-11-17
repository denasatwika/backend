import { createWalletClient, createPublicClient, http, parseAbi, keccak256, encodeAbiParameters } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { foundry } from 'viem/chains'

// Foundry test account #0
const PRIVATE_KEY = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80'
const FORWARDER_ADDRESS = '0x5FbDB2315678afecb367f032d93F642f64180aa3'
const LEAVE_CORE_ADDRESS = '0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512'

const FORWARDER_ABI = parseAbi([
  'function getNonce(address from) view returns (uint256)',
  'function forward((address from,address to,uint256 value,uint256 gas,uint256 nonce,uint256 deadline,bytes data) req, bytes signature)',
  'error Forwarder__InvalidSignature()',
])

const LEAVE_CORE_ABI = parseAbi([
  'function createRequest(bytes32 requestId, bytes32 docHash)',
])

async function main() {
  const account = privateKeyToAccount(PRIVATE_KEY)

  const publicClient = createPublicClient({
    chain: foundry,
    transport: http('http://127.0.0.1:8545'),
  })

  const walletClient = createWalletClient({
    account,
    chain: foundry,
    transport: http('http://127.0.0.1:8545'),
  })

  console.log('Account:', account.address)
  console.log('Forwarder:', FORWARDER_ADDRESS)
  console.log('LeaveCore:', LEAVE_CORE_ADDRESS)

  // Get nonce
  const nonce = await publicClient.readContract({
    address: FORWARDER_ADDRESS,
    abi: FORWARDER_ABI,
    functionName: 'getNonce',
    args: [account.address],
  })

  console.log('Nonce:', nonce)

  // Prepare the call data
  const requestId = keccak256(encodeAbiParameters(
    [{ type: 'string' }],
    ['TEST-001']
  ))
  const docHash = keccak256(encodeAbiParameters(
    [{ type: 'string' }],
    ['doc://test']
  ))

  console.log('RequestID:', requestId)
  console.log('DocHash:', docHash)

  // Encode the createRequest call
  const data = encodeAbiParameters(
    [
      { type: 'bytes4' },
      { type: 'bytes32' },
      { type: 'bytes32' }
    ],
    [
      '0x54f9cd07', // createRequest selector
      requestId,
      docHash
    ]
  )

  console.log('Encoded data:', data)
  console.log('Data hash:', keccak256(data))

  // Build the ForwardRequest
  const domain = {
    name: 'GaslessForwarder',
    version: '1',
    chainId: 31337,
    verifyingContract: FORWARDER_ADDRESS as `0x${string}`,
  }

  const types = {
    ForwardRequest: [
      { name: 'from', type: 'address' },
      { name: 'to', type: 'address' },
      { name: 'value', type: 'uint256' },
      { name: 'gas', type: 'uint256' },
      { name: 'nonce', type: 'uint256' },
      { name: 'deadline', type: 'uint256' },
      { name: 'dataHash', type: 'bytes32' },
    ],
  } as const

  const deadline = BigInt(Math.floor(Date.now() / 1000) + 3600)

  const message = {
    from: account.address,
    to: LEAVE_CORE_ADDRESS as `0x${string}`,
    value: 0n,
    gas: 500000n,
    nonce,
    deadline,
    dataHash: keccak256(data) as `0x${string}`,
  }

  console.log('\n=== SIGNING ===')
  console.log('Domain:', JSON.stringify(domain, null, 2))
  console.log('Message:', JSON.stringify({
    ...message,
    value: message.value.toString(),
    gas: message.gas.toString(),
    nonce: message.nonce.toString(),
    deadline: message.deadline.toString(),
  }, null, 2))

  // Sign with viem
  const signature = await account.signTypedData({
    domain,
    types,
    primaryType: 'ForwardRequest',
    message,
  })

  console.log('\nSignature:', signature)

  // Now try to forward it
  const request = {
    from: account.address,
    to: LEAVE_CORE_ADDRESS as `0x${string}`,
    value: 0n,
    gas: 500000n,
    nonce,
    deadline,
    data: data as `0x${string}`,
  }

  console.log('\n=== FORWARDING ===')
  console.log('Request:', JSON.stringify({
    ...request,
    value: request.value.toString(),
    gas: request.gas.toString(),
    nonce: request.nonce.toString(),
    deadline: request.deadline.toString(),
  }, null, 2))

  try {
    const hash = await walletClient.writeContract({
      address: FORWARDER_ADDRESS,
      abi: FORWARDER_ABI,
      functionName: 'forward',
      args: [request, signature],
    })

    console.log('\n✅ SUCCESS! Transaction hash:', hash)

    // Wait for transaction
    const receipt = await publicClient.waitForTransactionReceipt({ hash })
    console.log('Transaction confirmed in block:', receipt.blockNumber)
  } catch (error) {
    console.error('\n❌ FAILED:', error)
    if (error instanceof Error) {
      console.error('Error message:', error.message)
    }
  }
}

main().catch(console.error)

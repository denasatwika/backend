// script/test-create-request.ts
import { keccak256, stringToBytes, encodeFunctionData } from 'viem'
import { LeaveCoreClient } from '../src/lib/leavecore-client'
import { ForwarderClient } from '../src/lib/forwarder-client'
import { getForwarderConfig } from '../src/config/forwarder'

const ZERO_HASH = `0x${'00'.repeat(32)}` as `0x${string}`

async function testCreateRequest() {
  console.log('Testing LeaveCore request creation...\n')

  const config = getForwarderConfig()
  const leaveCoreClient = new LeaveCoreClient(config)
  const forwarderClient = new ForwarderClient(config)

  // Generate a test requestId
  const requestId = keccak256(stringToBytes(`test-request-${Date.now()}`)) as `0x${string}`

  console.log('Request ID:', requestId)
  console.log('LeaveCore Address:', config.leaveCoreAddress)
  console.log('Forwarder Address:', config.forwarderAddress)
  console.log('Relayer Address:', config.relayerAddress)
  console.log('')

  // Check if already processed
  console.log('Checking if request already exists...')
  const existing = await leaveCoreClient.getRequest(requestId)
  if (existing) {
    console.log('❌ Request already exists!')
    console.log('Status:', existing.status)
    return
  }
  console.log('✅ Request does not exist yet\n')

  // Create the request directly (simulating what the gasless forwarder would do)
  console.log('Creating request in LeaveCore...')
  try {
    const txHash = await leaveCoreClient.createRequest({
      requestId,
      docHash: ZERO_HASH,
    })
    console.log('✅ Transaction sent:', txHash)

    console.log('Waiting for confirmation...')
    const receipt = await leaveCoreClient.waitForReceipt(txHash)
    console.log('✅ Transaction confirmed!')
    console.log('Block:', receipt.blockNumber)
    console.log('Gas used:', receipt.gasUsed.toString())

    // Verify it was created
    console.log('\nVerifying request was created...')
    const request = await leaveCoreClient.getRequest(requestId)
    if (request) {
      console.log('✅ Request created successfully!')
      console.log('Requester:', request.requester)
      console.log('Status:', request.status, '(1 = CREATED)')
      console.log('Doc Hash:', request.docHash)
      console.log('Created At:', new Date(Number(request.createdAt) * 1000).toISOString())
    } else {
      console.log('❌ Request not found after creation')
    }
  } catch (error) {
    console.error('❌ Error creating request:', error)
    throw error
  }

  console.log('\n✅ Test completed successfully!')
  console.log(`\nYou can now approve this request with ID: ${requestId}`)

  process.exit(0)
}

testCreateRequest().catch((error) => {
  console.error('Error:', error)
  process.exit(1)
})

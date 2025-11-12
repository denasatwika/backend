#!/usr/bin/env bun
/**
 * Test script to verify SimpleLeaveBook integration
 * This tests the relayer's ability to record leaves on-chain
 */

import { randomBytes } from 'node:crypto'
import { keccak256, toHex, type Hex } from 'viem'
import { LeaveBookClient } from '../src/lib/leavebook-client'
import { getLeaveBookConfig } from '../src/config/leavebook'

async function main() {
  console.log('🔧 Testing SimpleLeaveBook Integration\n')

  // Get config
  const config = getLeaveBookConfig()
  console.log('📋 Configuration:')
  console.log(`  - Contract Address: ${config.contractAddress}`)
  console.log(`  - Relayer Address: ${config.relayerAddress}`)
  console.log(`  - RPC URL: ${config.rpcUrl}`)
  console.log(`  - Chain ID: ${config.chainId}\n`)

  // Create client
  const client = new LeaveBookClient(config)

  // Generate test data
  const requestId = keccak256(randomBytes(32)) as Hex
  const testRequester = config.relayerAddress // Using relayer address for testing
  const leaveType = 'Cuti'
  const startDate = Math.floor(Date.now() / 1000) // Current timestamp
  const endDate = startDate + (3 * 24 * 60 * 60) // 3 days later
  const leaveDays = 3
  const reason = 'Test leave request from backend'

  console.log('📝 Test Leave Data:')
  console.log(`  - Request ID: ${requestId}`)
  console.log(`  - Requester: ${testRequester}`)
  console.log(`  - Leave Type: ${leaveType}`)
  console.log(`  - Start Date: ${new Date(startDate * 1000).toISOString()}`)
  console.log(`  - End Date: ${new Date(endDate * 1000).toISOString()}`)
  console.log(`  - Leave Days: ${leaveDays}`)
  console.log(`  - Reason: ${reason}\n`)

  // Check if already processed
  console.log('🔍 Checking if request already processed...')
  const isProcessed = await client.processed(requestId)
  console.log(`  - Already processed: ${isProcessed}\n`)

  if (isProcessed) {
    console.log('⚠️  Request already exists. Generating new request ID...')
    const newRequestId = keccak256(toHex(Date.now().toString() + Math.random())) as Hex
    console.log(`  - New Request ID: ${newRequestId}\n`)

    // Re-check with new ID
    const newIsProcessed = await client.processed(newRequestId)
    if (newIsProcessed) {
      throw new Error('New request ID already processed - this should not happen')
    }

    // Update requestId
    return main() // Retry with new random data
  }

  // Record leave on-chain
  console.log('📤 Recording leave on-chain...')
  const txHash = await client.logLeave({
    requestId,
    requester: testRequester,
    leaveType,
    startDate,
    endDate,
    leaveDays,
    reason,
  })
  console.log(`  - Transaction Hash: ${txHash}\n`)

  // Wait for confirmation
  console.log('⏳ Waiting for transaction confirmation...')
  const receipt = await client.waitForReceipt(txHash)
  console.log(`  - Block Number: ${receipt.blockNumber}`)
  console.log(`  - Gas Used: ${receipt.gasUsed}`)
  console.log(`  - Status: ${receipt.status === 'success' ? '✅ Success' : '❌ Failed'}\n`)

  // Verify it's now processed
  console.log('✅ Verifying record was stored...')
  const nowProcessed = await client.processed(requestId)
  console.log(`  - Now processed: ${nowProcessed}\n`)

  if (!nowProcessed) {
    throw new Error('Record was not stored correctly!')
  }

  console.log('🎉 Test completed successfully!')
  console.log('\n📊 Summary:')
  console.log(`  - SimpleLeaveBook is working correctly at ${config.contractAddress}`)
  console.log(`  - Relayer ${config.relayerAddress} successfully signed and sent transaction`)
  console.log(`  - Leave record for request ${requestId} is now on-chain`)
}

main()
  .then(() => {
    console.log('\n✅ All tests passed!')
    process.exit(0)
  })
  .catch((error) => {
    console.error('\n❌ Test failed:', error)
    process.exit(1)
  })

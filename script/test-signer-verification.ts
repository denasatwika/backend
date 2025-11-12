#!/usr/bin/env bun
/**
 * Test script to verify transaction signer and record retrieval
 * This demonstrates that the relayer correctly signs transactions
 */

import { randomBytes } from 'node:crypto'
import { keccak256, recoverAddress, type Hex } from 'viem'
import { LeaveBookClient } from '../src/lib/leavebook-client'
import { getLeaveBookConfig } from '../src/config/leavebook'

async function main() {
  console.log('🔐 Testing Transaction Signer Verification\n')

  // Get config
  const config = getLeaveBookConfig()
  console.log('📋 Configuration:')
  console.log(`  - Contract: ${config.contractAddress}`)
  console.log(`  - Relayer: ${config.relayerAddress}\n`)

  // Create client
  const client = new LeaveBookClient(config)

  // Generate test data
  const requestId = keccak256(randomBytes(32)) as Hex
  const testRequester = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8' // Anvil account #1
  const leaveType = 'Sakit'
  const startDate = Math.floor(Date.now() / 1000)
  const endDate = startDate + (2 * 24 * 60 * 60) // 2 days
  const leaveDays = 2
  const reason = 'Testing signer verification'

  console.log('📝 Creating leave record...')
  console.log(`  - Request ID: ${requestId}`)
  console.log(`  - Requester: ${testRequester}\n`)

  // Record leave
  const txHash = await client.logLeave({
    requestId,
    requester: testRequester,
    leaveType,
    startDate,
    endDate,
    leaveDays,
    reason,
  })
  console.log(`✅ Transaction sent: ${txHash}\n`)

  // Wait for confirmation
  console.log('⏳ Waiting for confirmation...')
  const receipt = await client.waitForReceipt(txHash)
  console.log(`  - Block: ${receipt.blockNumber}`)
  console.log(`  - Status: ${receipt.status}\n`)

  // Get transaction details to verify signer
  console.log('🔍 Verifying transaction signer...')
  const publicClient = (client as any).publicClient
  const tx = await publicClient.getTransaction({ hash: txHash })

  console.log(`  - Transaction from: ${tx.from}`)
  console.log(`  - Expected relayer: ${config.relayerAddress}`)
  console.log(`  - Signer matches: ${tx.from.toLowerCase() === config.relayerAddress.toLowerCase() ? '✅ YES' : '❌ NO'}\n`)

  if (tx.from.toLowerCase() !== config.relayerAddress.toLowerCase()) {
    throw new Error('Transaction signer mismatch!')
  }

  // Read back the record
  console.log('📖 Reading record from contract...')
  const record = await client.getRecord(requestId)

  if (!record) {
    throw new Error('Failed to retrieve record!')
  }

  console.log('  - Record found!')
  console.log(`  - Requester: ${record.requester}`)
  console.log(`  - Leave Type: ${record.leaveType}`)
  console.log(`  - Start Date: ${new Date(Number(record.startDate) * 1000).toISOString()}`)
  console.log(`  - End Date: ${new Date(Number(record.endDate) * 1000).toISOString()}`)
  console.log(`  - Leave Days: ${record.leaveDays}`)
  console.log(`  - Reason: ${record.reason}\n`)

  // Verify record data matches
  console.log('✅ Verifying record data...')
  const checks = [
    { name: 'Requester', match: record.requester.toLowerCase() === testRequester.toLowerCase() },
    { name: 'Leave Type', match: record.leaveType === leaveType },
    { name: 'Start Date', match: Number(record.startDate) === startDate },
    { name: 'End Date', match: Number(record.endDate) === endDate },
    { name: 'Leave Days', match: Number(record.leaveDays) === leaveDays },
    { name: 'Reason', match: record.reason === reason },
  ]

  checks.forEach(check => {
    console.log(`  - ${check.name}: ${check.match ? '✅ Match' : '❌ Mismatch'}`)
  })

  const allMatch = checks.every(c => c.match)
  if (!allMatch) {
    throw new Error('Record data verification failed!')
  }

  console.log('\n🎉 All verifications passed!')
  console.log('\n📊 Summary:')
  console.log('  1. ✅ Transaction was signed by the correct relayer')
  console.log('  2. ✅ Record was stored correctly on-chain')
  console.log('  3. ✅ All record fields match the input data')
  console.log('  4. ✅ Backend can successfully interact with SimpleLeaveBook')
}

main()
  .then(() => {
    console.log('\n✅ Signer verification test passed!')
    process.exit(0)
  })
  .catch((error) => {
    console.error('\n❌ Test failed:', error)
    process.exit(1)
  })

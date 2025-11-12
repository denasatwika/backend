import { db } from '../src/db/db'
import { leaveChainRequests } from '../src/db/schema'

async function check() {
  const records = await db.select().from(leaveChainRequests)
  console.log('Total records:', records.length)
  console.log('\n=== Leave Chain Requests ===\n')

  records.forEach((record, i) => {
    console.log(`Record ${i + 1}:`)
    console.log(`  ID: ${record.id}`)
    console.log(`  Status: ${record.status}`)
    console.log(`  Requester: ${record.requesterAddress}`)
    console.log(`  Request ID: ${record.requestId}`)
    console.log(`  Leave Type: ${record.leaveType}`)
    console.log(`  Attempts: ${record.attempts}`)
    console.log(`  TX Hash: ${record.txHash || 'none'}`)
    console.log(`  Last Error: ${record.lastError || 'none'}`)
    console.log(`  Next Run At: ${record.nextRunAt || 'none'}`)
    console.log(`  Created: ${record.createdAt}`)
    console.log(`  Updated: ${record.updatedAt}`)
    console.log('')
  })

  process.exit(0)
}

check().catch(err => {
  console.error('Error:', err)
  process.exit(1)
})

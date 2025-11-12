/**
 * Example: How to integrate SimpleLeaveBook into an API endpoint
 *
 * This shows how you might create an endpoint that records an approved leave
 * request to the blockchain after it has been approved in your system.
 */

import { Hono } from 'hono'
import { keccak256, toHex, type Hex } from 'viem'
import { LeaveBookClient } from '../src/lib/leavebook-client'
import { getLeaveBookConfig } from '../src/config/leavebook'

const app = new Hono()

/**
 * POST /api/leaves/record-on-chain
 *
 * Records an approved leave request to the blockchain
 *
 * Body:
 * {
 *   "leaveRequestId": "uuid-from-database",
 *   "requesterAddress": "0x...",
 *   "leaveType": "Cuti",
 *   "startDate": "2025-11-15",
 *   "endDate": "2025-11-17",
 *   "leaveDays": 3,
 *   "reason": "Family vacation"
 * }
 */
app.post('/api/leaves/record-on-chain', async (c) => {
  try {
    // 1. Parse and validate request body
    const body = await c.req.json()
    const {
      leaveRequestId,
      requesterAddress,
      leaveType,
      startDate,
      endDate,
      leaveDays,
      reason,
    } = body

    // Basic validation
    if (!leaveRequestId || !requesterAddress || !leaveType || !startDate || !endDate || !leaveDays || !reason) {
      return c.json({ error: 'Missing required fields' }, 400)
    }

    // 2. Generate deterministic requestId from leaveRequestId
    // This ensures the same database record always maps to the same on-chain ID
    const requestId = keccak256(toHex(leaveRequestId)) as Hex

    // 3. Convert dates to Unix timestamps
    const startTimestamp = Math.floor(new Date(startDate).getTime() / 1000)
    const endTimestamp = Math.floor(new Date(endDate).getTime() / 1000)

    // 4. Initialize client
    const client = new LeaveBookClient(getLeaveBookConfig())

    // 5. Check if already recorded (idempotency)
    const alreadyProcessed = await client.processed(requestId)
    if (alreadyProcessed) {
      return c.json({
        success: true,
        message: 'Leave already recorded on-chain',
        requestId,
        alreadyExists: true,
      })
    }

    // 6. Record leave on-chain
    console.log(`Recording leave ${leaveRequestId} on-chain...`)
    const txHash = await client.logLeave({
      requestId,
      requester: requesterAddress as `0x${string}`,
      leaveType,
      startDate: startTimestamp,
      endDate: endTimestamp,
      leaveDays,
      reason,
    })

    // 7. Wait for confirmation (optional - can do this async)
    console.log(`Transaction sent: ${txHash}. Waiting for confirmation...`)
    const receipt = await client.waitForReceipt(txHash)

    // 8. Verify record was stored
    const record = await client.getRecord(requestId)
    if (!record) {
      throw new Error('Record verification failed - not found on-chain')
    }

    // 9. Return success response
    return c.json({
      success: true,
      message: 'Leave recorded on-chain successfully',
      data: {
        leaveRequestId,
        requestId,
        transactionHash: txHash,
        blockNumber: receipt.blockNumber.toString(),
        gasUsed: receipt.gasUsed.toString(),
        record: {
          requester: record.requester,
          leaveType: record.leaveType,
          startDate: new Date(Number(record.startDate) * 1000).toISOString(),
          endDate: new Date(Number(record.endDate) * 1000).toISOString(),
          leaveDays: Number(record.leaveDays),
          reason: record.reason,
        },
      },
    })
  } catch (error) {
    console.error('Error recording leave on-chain:', error)
    return c.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      },
      500
    )
  }
})

/**
 * GET /api/leaves/:requestId/on-chain
 *
 * Retrieve on-chain leave record
 */
app.get('/api/leaves/:requestId/on-chain', async (c) => {
  try {
    const { requestId: leaveRequestId } = c.req.param()

    // Generate the same requestId hash
    const requestId = keccak256(toHex(leaveRequestId)) as Hex

    const client = new LeaveBookClient(getLeaveBookConfig())

    // Check if processed
    const isProcessed = await client.processed(requestId)
    if (!isProcessed) {
      return c.json({ error: 'Leave not found on-chain' }, 404)
    }

    // Get record
    const record = await client.getRecord(requestId)
    if (!record) {
      return c.json({ error: 'Failed to retrieve record' }, 500)
    }

    return c.json({
      success: true,
      data: {
        requestId,
        leaveRequestId,
        requester: record.requester,
        leaveType: record.leaveType,
        startDate: new Date(Number(record.startDate) * 1000).toISOString(),
        endDate: new Date(Number(record.endDate) * 1000).toISOString(),
        leaveDays: Number(record.leaveDays),
        reason: record.reason,
      },
    })
  } catch (error) {
    console.error('Error fetching on-chain record:', error)
    return c.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      },
      500
    )
  }
})

/**
 * Example workflow in your application:
 *
 * 1. User submits leave request → Stored in database with status PENDING
 * 2. Approvers approve the request → Status updated to APPROVED
 * 3. Backend calls POST /api/leaves/record-on-chain → Leave recorded to blockchain
 * 4. Update database with transaction hash and on-chain status
 * 5. User can view on-chain proof via GET /api/leaves/:id/on-chain
 */

// Export for integration into your main app
export default app

/**
 * Usage in your main index.ts:
 *
 * import { Hono } from 'hono'
 * import leaveChainRoutes from './routes/leave-chain'
 *
 * const app = new Hono()
 * app.route('/', leaveChainRoutes)
 *
 * export default app
 */

/**
 * Example database schema additions:
 *
 * ALTER TABLE leave_requests ADD COLUMN on_chain_request_id VARCHAR(66);
 * ALTER TABLE leave_requests ADD COLUMN on_chain_tx_hash VARCHAR(66);
 * ALTER TABLE leave_requests ADD COLUMN on_chain_block_number BIGINT;
 * ALTER TABLE leave_requests ADD COLUMN on_chain_recorded_at TIMESTAMP;
 * ALTER TABLE leave_requests ADD COLUMN on_chain_status VARCHAR(20); -- PENDING, RECORDED, FAILED
 */

/**
 * Example cURL requests:
 *
 * # Record a leave on-chain
 * curl -X POST http://localhost:8787/api/leaves/record-on-chain \
 *   -H "Content-Type: application/json" \
 *   -d '{
 *     "leaveRequestId": "123e4567-e89b-12d3-a456-426614174000",
 *     "requesterAddress": "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
 *     "leaveType": "Cuti",
 *     "startDate": "2025-11-15",
 *     "endDate": "2025-11-17",
 *     "leaveDays": 3,
 *     "reason": "Family vacation"
 *   }'
 *
 * # Get on-chain record
 * curl http://localhost:8787/api/leaves/123e4567-e89b-12d3-a456-426614174000/on-chain
 */

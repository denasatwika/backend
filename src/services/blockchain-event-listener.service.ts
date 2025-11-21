import { createPublicClient, http, parseAbiItem, type Address, type Hex, type Log } from 'viem'
import { localhost } from 'viem/chains'
import { getChainConfig } from '../config/chain'
import { db } from '../db/db'
import { leaveRequests, approvals } from '../db/schema'
import { eq } from 'drizzle-orm'
import { blockchainReader, RequestStatus } from './blockchain-reader.service'

type EventHandler = (log: Log) => Promise<void>

export class BlockchainEventListenerService {
  private client: ReturnType<typeof createPublicClient>
  private chainConfig: ReturnType<typeof getChainConfig>
  private isListening = false
  private lastProcessedBlock: bigint = 0n

  constructor() {
    this.chainConfig = getChainConfig()
    this.client = createPublicClient({
      chain: localhost,
      transport: http(this.chainConfig.rpcUrl),
    })
  }

  /**
   * Start listening to blockchain events
   */
  async start(fromBlock?: bigint) {
    if (this.isListening) {
      console.log('[BlockchainEventListener] Already listening')
      return
    }

    this.isListening = true
    this.lastProcessedBlock = fromBlock ?? (await this.client.getBlockNumber())

    console.log(`[BlockchainEventListener] Starting from block ${this.lastProcessedBlock}`)

    // Poll for new blocks every 2 seconds
    this.pollForEvents()
  }

  /**
   * Stop listening
   */
  stop() {
    this.isListening = false
    console.log('[BlockchainEventListener] Stopped')
  }

  /**
   * Poll for new events
   */
  private async pollForEvents() {
    while (this.isListening) {
      try {
        const currentBlock = await this.client.getBlockNumber()

        if (currentBlock > this.lastProcessedBlock) {
          await this.processBlockRange(this.lastProcessedBlock + 1n, currentBlock)
          this.lastProcessedBlock = currentBlock
        }

        // Wait 2 seconds before next poll
        await new Promise((resolve) => setTimeout(resolve, 2000))
      } catch (error) {
        console.error('[BlockchainEventListener] Error in poll loop:', error)
        // Continue polling even if error occurs
        await new Promise((resolve) => setTimeout(resolve, 5000))
      }
    }
  }

  /**
   * Process events in a block range
   */
  private async processBlockRange(fromBlock: bigint, toBlock: bigint) {
    console.log(`[BlockchainEventListener] Processing blocks ${fromBlock} to ${toBlock}`)

    // Get all relevant events
    await Promise.all([
      this.processRequestCreatedEvents(fromBlock, toBlock),
      this.processRequestApprovedEvents(fromBlock, toBlock),
      this.processApprovalCollectedEvents(fromBlock, toBlock),
    ])
  }

  /**
   * Handle RequestCreated events from LeaveCore
   */
  private async processRequestCreatedEvents(fromBlock: bigint, toBlock: bigint) {
    if (!this.chainConfig.leaveCoreAddress) return

    try {
      const logs = await this.client.getLogs({
        address: this.chainConfig.leaveCoreAddress as Address,
        event: parseAbiItem(
          'event RequestCreated(bytes32 indexed requestId, address indexed requester, bytes32 docHash, uint256 createdAt)',
        ),
        fromBlock,
        toBlock,
      })

      for (const log of logs) {
        await this.handleRequestCreated(log)
      }
    } catch (error) {
      console.error('[BlockchainEventListener] Error processing RequestCreated:', error)
    }
  }

  /**
   * Handle RequestApproved events from LeaveCore
   */
  private async processRequestApprovedEvents(fromBlock: bigint, toBlock: bigint) {
    if (!this.chainConfig.leaveCoreAddress) return

    try {
      const logs = await this.client.getLogs({
        address: this.chainConfig.leaveCoreAddress as Address,
        event: parseAbiItem('event RequestApproved(bytes32 indexed requestId)'),
        fromBlock,
        toBlock,
      })

      for (const log of logs) {
        await this.handleRequestApproved(log)
      }
    } catch (error) {
      console.error('[BlockchainEventListener] Error processing RequestApproved:', error)
    }
  }

  /**
   * Handle ApprovalCollected events from CompanyMultisig
   */
  private async processApprovalCollectedEvents(fromBlock: bigint, toBlock: bigint) {
    if (!this.chainConfig.companyMultisigAddress) return

    try {
      const logs = await this.client.getLogs({
        address: this.chainConfig.companyMultisigAddress as Address,
        event: parseAbiItem(
          'event ApprovalCollected(bytes32 indexed requestId, address indexed signer, uint8 indexed role)',
        ),
        fromBlock,
        toBlock,
      })

      for (const log of logs) {
        await this.handleApprovalCollected(log)
      }
    } catch (error) {
      console.error('[BlockchainEventListener] Error processing ApprovalCollected:', error)
    }
  }

  /**
   * Handler for RequestCreated event
   */
  private async handleRequestCreated(log: Log) {
    const { args, transactionHash } = log as any

    const requestId = args.requestId as Hex
    const requester = args.requester as Address

    console.log(`[BlockchainEventListener] RequestCreated: ${requestId}`)

    // Find matching leave_request by looking for the requester's wallet
    // and recent creation time
    try {
      const result = await db
        .update(leaveRequests)
        .set({
          blockchainTxHash: transactionHash,
          blockchainStatus: 'CREATED',
          updatedAt: new Date(),
        })
        .where(eq(leaveRequests.blockchainTxHash, transactionHash))
        .returning()

      if (result.length > 0) {
        console.log(`[BlockchainEventListener] Updated leave request: ${result[0].id}`)
      }
    } catch (error) {
      console.error('[BlockchainEventListener] Error updating leave request:', error)
    }
  }

  /**
   * Handler for RequestApproved event
   */
  private async handleRequestApproved(log: Log) {
    const { args, transactionHash } = log as any
    const requestId = args.requestId as Hex

    console.log(`[BlockchainEventListener] RequestApproved: ${requestId}`)

    // Read current blockchain state
    const blockchainState = await blockchainReader.getLeaveRequest(requestId)
    if (!blockchainState) return

    const statusString = blockchainReader.statusToString(blockchainState.status)

    // Update all matching leave requests
    try {
      await db
        .update(leaveRequests)
        .set({
          blockchainStatus: statusString,
          status: blockchainState.status >= RequestStatus.APPROVED ? 'APPROVED' : 'PENDING',
          updatedAt: new Date(),
        })
        .where(eq(leaveRequests.blockchainTxHash, transactionHash))

      console.log(`[BlockchainEventListener] Updated request status to ${statusString}`)
    } catch (error) {
      console.error('[BlockchainEventListener] Error updating request status:', error)
    }
  }

  /**
   * Handler for ApprovalCollected event
   */
  private async handleApprovalCollected(log: Log) {
    const { args, transactionHash } = log as any

    const requestId = args.requestId as Hex
    const signer = args.signer as Address
    const role = args.role

    console.log(`[BlockchainEventListener] ApprovalCollected: ${requestId} by ${signer} (role ${role})`)

    // Update approval record with blockchain confirmation
    try {
      // Find approval by signer wallet and request
      // This is a simplified version - in production you'd need more precise matching
      await db
        .update(approvals)
        .set({
          blockchainTxHash: transactionHash,
          blockchainConfirmedAt: new Date(),
          blockchainSynced: true,
          status: 'APPROVED',
          decidedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(approvals.blockchainTxHash, transactionHash))

      console.log(`[BlockchainEventListener] Updated approval for ${signer}`)
    } catch (error) {
      console.error('[BlockchainEventListener] Error updating approval:', error)
    }
  }
}

// Singleton instance
export const blockchainEventListener = new BlockchainEventListenerService()

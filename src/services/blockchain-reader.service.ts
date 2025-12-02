import { createPublicClient, http, type Address, type Hex } from 'viem'
import { localhost } from 'viem/chains'
import { getChainConfig } from '../config/chain'

// Contract ABIs (minimal - only what we need to read)
const LEAVE_CORE_ABI = [
  {
    type: 'function',
    name: 'getRequest',
    inputs: [{ name: 'requestId', type: 'bytes32' }],
    outputs: [
      { name: 'requester', type: 'address' },
      { name: 'docHash', type: 'bytes32' },
      { name: 'status', type: 'uint8' },
      { name: 'createdAt', type: 'uint64' },
      { name: 'executedAt', type: 'uint64' },
    ],
    stateMutability: 'view',
  },
] as const

const COMPANY_MULTISIG_ABI = [
  {
    type: 'function',
    name: 'getRequestState',
    inputs: [{ name: 'requestId', type: 'bytes32' }],
    outputs: [
      { name: 'approvals', type: 'uint32' },
      { name: 'threshold', type: 'uint32' },
      { name: 'partialNotified', type: 'bool' },
      { name: 'thresholdReached', type: 'bool' },
      { name: 'executed', type: 'bool' },
    ],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'getThreshold',
    inputs: [],
    outputs: [{ name: '', type: 'uint256' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'hasApproved',
    inputs: [
      { name: 'requestId', type: 'bytes32' },
      { name: 'account', type: 'address' },
    ],
    outputs: [{ name: '', type: 'bool' }],
    stateMutability: 'view',
  },
  {
    type: 'event',
    name: 'ApprovalCollected',
    inputs: [
      { name: 'requestId', type: 'bytes32', indexed: true },
      { name: 'approver', type: 'address', indexed: true },
      { name: 'role', type: 'uint8', indexed: false },
    ],
  },
] as const

// Status enum from LeaveCore contract
export enum RequestStatus {
  NONE = 0,
  CREATED = 1,
  PARTIALLY_APPROVED = 2,
  APPROVED = 3,
  EXECUTED = 4,
  REJECTED = 5,
}

export type LeaveRequestOnChain = {
  requester: Address
  docHash: Hex
  status: RequestStatus
  createdAt: bigint
  executedAt: bigint
}

export type MultisigState = {
  approvalCount: number
  threshold: number
  partialNotified: boolean
  thresholdReached: boolean
  executed: boolean
}

export class BlockchainReaderService {
  private client: ReturnType<typeof createPublicClient>
  private chainConfig: ReturnType<typeof getChainConfig>

  constructor() {
    this.chainConfig = getChainConfig()

    // Create public client for reading blockchain
    this.client = createPublicClient({
      chain: localhost,
      transport: http(this.chainConfig.rpcUrl),
    })
  }

  /**
   * Read leave request data from LeaveCore contract
   */
  async getLeaveRequest(requestId: Hex): Promise<LeaveRequestOnChain | null> {
    if (!this.chainConfig.leaveCoreAddress) {
      throw new Error('LeaveCore address not configured')
    }

    try {
      const result = await this.client.readContract({
        address: this.chainConfig.leaveCoreAddress as Address,
        abi: LEAVE_CORE_ABI,
        functionName: 'getRequest',
        args: [requestId],
      })

      return {
        requester: result[0],
        docHash: result[1],
        status: result[2] as RequestStatus,
        createdAt: result[3],
        executedAt: result[4],
      }
    } catch (error) {
      console.error(`[BlockchainReader] Failed to read request ${requestId}:`, error)
      return null
    }
  }

  /**
   * Read multisig state from CompanyMultisig contract
   */
  async getMultisigState(requestId: Hex): Promise<MultisigState | null> {
    if (!this.chainConfig.companyMultisigAddress) {
      throw new Error('CompanyMultisig address not configured')
    }

    try {
      const result = await this.client.readContract({
        address: this.chainConfig.companyMultisigAddress as Address,
        abi: COMPANY_MULTISIG_ABI,
        functionName: 'getRequestState',
        args: [requestId],
      })

      return {
        approvalCount: Number(result[0]),
        threshold: Number(result[1]),
        partialNotified: result[2],
        thresholdReached: result[3],
        executed: result[4],
      }
    } catch (error) {
      console.error(`[BlockchainReader] Failed to read multisig state for ${requestId}:`, error)
      return null
    }
  }

  /**
   * Get approval threshold from multisig contract
   */
  async getThreshold(): Promise<number> {
    if (!this.chainConfig.companyMultisigAddress) {
      throw new Error('CompanyMultisig address not configured')
    }

    try {
      const result = await this.client.readContract({
        address: this.chainConfig.companyMultisigAddress as Address,
        abi: COMPANY_MULTISIG_ABI,
        functionName: 'getThreshold',
      })

      return Number(result)
    } catch (error) {
      console.error('[BlockchainReader] Failed to read threshold:', error)
      return 3 // Default fallback
    }
  }

  /**
   * Check if specific address has approved a request
   */
  async hasApproved(requestId: Hex, approverAddress: Address): Promise<boolean> {
    if (!this.chainConfig.companyMultisigAddress) {
      throw new Error('CompanyMultisig address not configured')
    }

    try {
      const result = await this.client.readContract({
        address: this.chainConfig.companyMultisigAddress as Address,
        abi: COMPANY_MULTISIG_ABI,
        functionName: 'hasApproved',
        args: [requestId, approverAddress],
      })

      return result
    } catch (error) {
      console.error(`[BlockchainReader] Failed to check approval for ${approverAddress}:`, error)
      return false
    }
  }

  /**
   * Get transaction hash for a specific approval by querying blockchain events
   */
  async getApprovalTxHash(requestId: Hex, approverAddress: Address): Promise<Hex | null> {
    if (!this.chainConfig.companyMultisigAddress) {
      throw new Error('CompanyMultisig address not configured')
    }

    try {
      const logs = await this.client.getLogs({
        address: this.chainConfig.companyMultisigAddress as Address,
        event: {
          type: 'event',
          name: 'ApprovalCollected',
          inputs: [
            { name: 'requestId', type: 'bytes32', indexed: true },
            { name: 'approver', type: 'address', indexed: true },
            { name: 'role', type: 'uint8', indexed: false },
          ],
        },
        args: {
          requestId: requestId,
          approver: approverAddress,
        },
        fromBlock: 0n,
        toBlock: 'latest',
      })

      if (logs.length > 0) {
        // Return the most recent approval tx hash
        return logs[logs.length - 1].transactionHash
      }

      return null
    } catch (error) {
      console.error(`[BlockchainReader] Failed to get approval tx hash for ${approverAddress}:`, error)
      return null
    }
  }

  /**
   * Get transaction receipt to check if tx was mined
   */
  async getTransactionReceipt(txHash: Hex) {
    try {
      return await this.client.getTransactionReceipt({ hash: txHash })
    } catch (error) {
      console.error(`[BlockchainReader] Failed to get receipt for ${txHash}:`, error)
      return null
    }
  }

  /**
   * Get current block number
   */
  async getBlockNumber(): Promise<bigint> {
    return await this.client.getBlockNumber()
  }

  /**
   * Convert RequestStatus enum to string
   */
  statusToString(status: RequestStatus): string {
    switch (status) {
      case RequestStatus.NONE:
        return 'NONE'
      case RequestStatus.CREATED:
        return 'CREATED'
      case RequestStatus.PARTIALLY_APPROVED:
        return 'PARTIALLY_APPROVED'
      case RequestStatus.APPROVED:
        return 'APPROVED'
      case RequestStatus.EXECUTED:
        return 'EXECUTED'
      case RequestStatus.REJECTED:
        return 'REJECTED'
      default:
        return 'UNKNOWN'
    }
  }
}

// Singleton instance
export const blockchainReader = new BlockchainReaderService()

import type { Address, Hash, Hex, PublicClient, WalletClient } from 'viem'
import { createPublicClient, createWalletClient, defineChain, http } from 'viem'
import { privateKeyToAccount, type PrivateKeyAccount } from 'viem/accounts'

import { getForwarderConfig, type ForwarderConfig } from '../config/forwarder'
import { DomainError } from '../types/errors'

export enum LeaveRequestStatus {
  NONE = 0,
  CREATED = 1,
  PARTIALLY_APPROVED = 2,
  APPROVED = 3,
  EXECUTED = 4,
  REJECTED = 5,
}

export enum LeaveType {
  NONE = 0,
  CUTI = 1,
  SAKIT = 2,
  IZIN = 3,
}

const LEAVE_CORE_ABI = [
  {
    type: 'function',
    name: 'createRequest',
    inputs: [
      { name: 'requestId', type: 'bytes32' },
      { name: 'docHash', type: 'bytes32' },
      { name: 'leaveType', type: 'uint8' },
      { name: 'leaveDays', type: 'uint32' },
    ],
    outputs: [],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    name: 'markPartiallyApproved',
    inputs: [{ name: 'requestId', type: 'bytes32' }],
    outputs: [],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    name: 'markApproved',
    inputs: [{ name: 'requestId', type: 'bytes32' }],
    outputs: [],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    name: 'execute',
    inputs: [{ name: 'requestId', type: 'bytes32' }],
    outputs: [],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    name: 'reject',
    inputs: [
      { name: 'requestId', type: 'bytes32' },
      { name: 'reason', type: 'string' },
    ],
    outputs: [],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    name: 'getRequest',
    inputs: [{ name: 'requestId', type: 'bytes32' }],
    outputs: [
      {
        name: '',
        type: 'tuple',
        components: [
          { name: 'requester', type: 'address' },
          { name: 'docHash', type: 'bytes32' },
          { name: 'createdAt', type: 'uint64' },
          { name: 'executedAt', type: 'uint64' },
          { name: 'status', type: 'uint8' },
          { name: 'leaveType', type: 'uint8' },
          { name: 'leaveDays', type: 'uint32' },
        ],
      },
    ],
    stateMutability: 'view',
  },
  {
    type: 'event',
    name: 'RequestCreated',
    inputs: [
      { name: 'requestId', type: 'bytes32', indexed: true },
      { name: 'requester', type: 'address', indexed: true },
      { name: 'leaveType', type: 'uint8', indexed: false },
      { name: 'leaveDays', type: 'uint32', indexed: false },
    ],
  },
  {
    type: 'event',
    name: 'RequestApproved',
    inputs: [{ name: 'requestId', type: 'bytes32', indexed: true }],
  },
  {
    type: 'event',
    name: 'RequestExecuted',
    inputs: [{ name: 'requestId', type: 'bytes32', indexed: true }],
  },
  {
    type: 'event',
    name: 'RequestRejected',
    inputs: [
      { name: 'requestId', type: 'bytes32', indexed: true },
      { name: 'reason', type: 'string', indexed: false },
    ],
  },
] as const

const buildChain = (config: ForwarderConfig) =>
  defineChain({
    id: config.chainId,
    name: 'LeaveCore Chain',
    network: `leavecore-${config.chainId}`,
    nativeCurrency: {
      name: 'Ether',
      symbol: 'ETH',
      decimals: 18,
    },
    rpcUrls: {
      default: { http: [config.rpcUrl] },
      public: { http: [config.rpcUrl] },
    },
  })

export type RequestMeta = {
  requester: Address
  docHash: Hex
  createdAt: bigint
  executedAt: bigint
  status: LeaveRequestStatus
  leaveType: LeaveType
  leaveDays: number
}

export type RequestCreatedEvent = {
  requestId: Hex
  requester: Address
  leaveType: LeaveType
  leaveDays: number
  transactionHash: Hash
}

export type RequestApprovedEvent = {
  requestId: Hex
  transactionHash: Hash
}

export type RequestExecutedEvent = {
  requestId: Hex
  transactionHash: Hash
}

export type RequestRejectedEvent = {
  requestId: Hex
  reason: string
  transactionHash: Hash
}

export class LeaveCoreClient {
  private readonly config: ForwarderConfig
  private readonly chain: ReturnType<typeof buildChain>
  private readonly relayerAccount: PrivateKeyAccount
  private readonly publicClient: PublicClient
  private readonly walletClient: WalletClient

  constructor(config?: ForwarderConfig) {
    this.config = config ?? getForwarderConfig()
    this.chain = buildChain(this.config)
    this.relayerAccount = privateKeyToAccount(this.config.relayerPrivateKey)
    this.publicClient = createPublicClient({
      chain: this.chain,
      transport: http(this.config.rpcUrl),
    })
    this.walletClient = createWalletClient({
      account: this.relayerAccount,
      chain: this.chain,
      transport: http(this.config.rpcUrl),
    })
  }

  async getRequest(requestId: Hex): Promise<RequestMeta | null> {
    try {
      const result = await this.publicClient.readContract({
        address: this.config.leaveCoreAddress,
        abi: LEAVE_CORE_ABI,
        functionName: 'getRequest',
        args: [requestId],
      }) as {
        requester: Address
        docHash: Hex
        createdAt: bigint
        executedAt: bigint
        status: number
        leaveType: number
        leaveDays: number
      }

      // If status is NONE, the request doesn't exist
      if (result.status === LeaveRequestStatus.NONE) {
        return null
      }

      return {
        requester: result.requester,
        docHash: result.docHash,
        createdAt: result.createdAt,
        executedAt: result.executedAt,
        status: result.status as LeaveRequestStatus,
        leaveType: result.leaveType as LeaveType,
        leaveDays: result.leaveDays,
      }
    } catch (error) {
      return null
    }
  }

  async processed(requestId: Hex): Promise<boolean> {
    const meta = await this.getRequest(requestId)
    return meta !== null && meta.status !== LeaveRequestStatus.NONE
  }

  async createRequest(input: {
    requestId: Hex
    docHash: Hex
    leaveType: LeaveType
    leaveDays: number
  }): Promise<Hash> {
    try {
      return await this.walletClient.writeContract({
        address: this.config.leaveCoreAddress,
        abi: LEAVE_CORE_ABI,
        functionName: 'createRequest',
        args: [input.requestId, input.docHash, input.leaveType, input.leaveDays],
        account: this.relayerAccount,
        chain: this.chain,
      })
    } catch (error) {
      throw new DomainError(
        error instanceof Error ? error.message : 'Failed to create leave request on-chain',
        500,
      )
    }
  }

  async markPartiallyApproved(requestId: Hex): Promise<Hash> {
    try {
      return await this.walletClient.writeContract({
        address: this.config.leaveCoreAddress,
        abi: LEAVE_CORE_ABI,
        functionName: 'markPartiallyApproved',
        args: [requestId],
        account: this.relayerAccount,
        chain: this.chain,
      })
    } catch (error) {
      throw new DomainError(
        error instanceof Error ? error.message : 'Failed to mark request as partially approved',
        500,
      )
    }
  }

  async markApproved(requestId: Hex): Promise<Hash> {
    try {
      return await this.walletClient.writeContract({
        address: this.config.leaveCoreAddress,
        abi: LEAVE_CORE_ABI,
        functionName: 'markApproved',
        args: [requestId],
        account: this.relayerAccount,
        chain: this.chain,
      })
    } catch (error) {
      throw new DomainError(
        error instanceof Error ? error.message : 'Failed to mark request as approved',
        500,
      )
    }
  }

  async execute(requestId: Hex): Promise<Hash> {
    try {
      return await this.walletClient.writeContract({
        address: this.config.leaveCoreAddress,
        abi: LEAVE_CORE_ABI,
        functionName: 'execute',
        args: [requestId],
        account: this.relayerAccount,
        chain: this.chain,
      })
    } catch (error) {
      throw new DomainError(
        error instanceof Error ? error.message : 'Failed to execute leave request',
        500,
      )
    }
  }

  async reject(requestId: Hex, reason: string): Promise<Hash> {
    try {
      return await this.walletClient.writeContract({
        address: this.config.leaveCoreAddress,
        abi: LEAVE_CORE_ABI,
        functionName: 'reject',
        args: [requestId, reason],
        account: this.relayerAccount,
        chain: this.chain,
      })
    } catch (error) {
      throw new DomainError(
        error instanceof Error ? error.message : 'Failed to reject leave request',
        500,
      )
    }
  }

  async waitForReceipt(hash: Hash) {
    return this.publicClient.waitForTransactionReceipt({ hash })
  }

  async getReceipt(hash: Hash) {
    try {
      return await this.publicClient.getTransactionReceipt({ hash })
    } catch (error) {
      return null
    }
  }

  watchRequestCreated(handler: (log: RequestCreatedEvent) => Promise<void> | void) {
    return this.publicClient.watchContractEvent({
      address: this.config.leaveCoreAddress,
      abi: LEAVE_CORE_ABI,
      eventName: 'RequestCreated',
      onLogs: (logs) => {
        logs.forEach((log) => {
          handler({
            requestId: log.args.requestId as Hex,
            requester: log.args.requester as Address,
            transactionHash: log.transactionHash,
          })
        })
      },
      onError: (error) => {
        console.warn('[leavecore] RequestCreated event listener error', error)
      },
    })
  }

  watchRequestApproved(handler: (log: RequestApprovedEvent) => Promise<void> | void) {
    return this.publicClient.watchContractEvent({
      address: this.config.leaveCoreAddress,
      abi: LEAVE_CORE_ABI,
      eventName: 'RequestApproved',
      onLogs: (logs) => {
        logs.forEach((log) => {
          handler({
            requestId: log.args.requestId as Hex,
            transactionHash: log.transactionHash,
          })
        })
      },
      onError: (error) => {
        console.warn('[leavecore] RequestApproved event listener error', error)
      },
    })
  }

  watchRequestExecuted(handler: (log: RequestExecutedEvent) => Promise<void> | void) {
    return this.publicClient.watchContractEvent({
      address: this.config.leaveCoreAddress,
      abi: LEAVE_CORE_ABI,
      eventName: 'RequestExecuted',
      onLogs: (logs) => {
        logs.forEach((log) => {
          handler({
            requestId: log.args.requestId as Hex,
            transactionHash: log.transactionHash,
          })
        })
      },
      onError: (error) => {
        console.warn('[leavecore] RequestExecuted event listener error', error)
      },
    })
  }

  watchRequestRejected(handler: (log: RequestRejectedEvent) => Promise<void> | void) {
    return this.publicClient.watchContractEvent({
      address: this.config.leaveCoreAddress,
      abi: LEAVE_CORE_ABI,
      eventName: 'RequestRejected',
      onLogs: (logs) => {
        logs.forEach((log) => {
          handler({
            requestId: log.args.requestId as Hex,
            reason: log.args.reason as string,
            transactionHash: log.transactionHash,
          })
        })
      },
      onError: (error) => {
        console.warn('[leavecore] RequestRejected event listener error', error)
      },
    })
  }
}

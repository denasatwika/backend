import type { Address, Hash, Hex, PublicClient, WalletClient } from 'viem'
import { createPublicClient, createWalletClient, defineChain, http } from 'viem'
import { privateKeyToAccount, type PrivateKeyAccount } from 'viem/accounts'

import { getLeaveBookConfig, type LeaveBookConfig } from '../config/leavebook'
import { DomainError } from '../types/errors'

const LEAVE_BOOK_ABI = [
  {
    type: 'function',
    name: 'recordLeave',
    inputs: [
      { name: 'requestId', type: 'bytes32' },
      { name: 'requester', type: 'address' },
      { name: 'leaveType', type: 'string' },
      { name: 'startDate', type: 'uint64' },
      { name: 'endDate', type: 'uint64' },
      { name: 'leaveDays', type: 'uint32' },
      { name: 'reason', type: 'string' },
    ],
    outputs: [],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    name: 'processed',
    inputs: [{ name: 'requestId', type: 'bytes32' }],
    outputs: [{ name: '', type: 'bool' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'getRecord',
    inputs: [{ name: 'requestId', type: 'bytes32' }],
    outputs: [
      {
        name: '',
        type: 'tuple',
        components: [
          { name: 'requester', type: 'address' },
          { name: 'leaveType', type: 'string' },
          { name: 'startDate', type: 'uint64' },
          { name: 'endDate', type: 'uint64' },
          { name: 'leaveDays', type: 'uint32' },
          { name: 'reason', type: 'string' },
        ],
      },
    ],
    stateMutability: 'view',
  },
  {
    type: 'event',
    name: 'LeaveRecorded',
    inputs: [
      { name: 'requestId', type: 'bytes32', indexed: true },
      { name: 'requester', type: 'address', indexed: true },
      { name: 'leaveType', type: 'string', indexed: false },
      { name: 'startDate', type: 'uint64', indexed: false },
      { name: 'endDate', type: 'uint64', indexed: false },
      { name: 'leaveDays', type: 'uint32', indexed: false },
      { name: 'reason', type: 'string', indexed: false },
    ],
  },
] as const

const buildChain = (config: LeaveBookConfig) =>
  defineChain({
    id: config.chainId,
    name: 'LeaveBook Chain',
    network: `leavebook-${config.chainId}`,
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

export type LeaveRecordedEvent = {
  requestId: Hex
  requester: Address
  leaveType: string
  startDate: bigint
  endDate: bigint
  leaveDays: bigint
  reason: string
  transactionHash: Hash
}

export class LeaveBookClient {
  private readonly config: LeaveBookConfig
  private readonly chain: ReturnType<typeof buildChain>
  private readonly relayerAccount: PrivateKeyAccount
  private readonly publicClient: PublicClient
  private readonly walletClient: WalletClient

  constructor(config?: LeaveBookConfig) {
    this.config = config ?? getLeaveBookConfig()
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

  async processed(requestId: Hex): Promise<boolean> {
    return this.publicClient.readContract({
      address: this.config.contractAddress,
      abi: LEAVE_BOOK_ABI,
      functionName: 'processed',
      args: [requestId],
    })
  }

  async getRecord(requestId: Hex): Promise<{
    requester: Address
    leaveType: string
    startDate: bigint
    endDate: bigint
    leaveDays: bigint
    reason: string
  } | null> {
    try {
      const result = await this.publicClient.readContract({
        address: this.config.contractAddress,
        abi: LEAVE_BOOK_ABI,
        functionName: 'getRecord',
        args: [requestId],
      }) as {
        requester: Address
        leaveType: string
        startDate: bigint
        endDate: bigint
        leaveDays: bigint
        reason: string
      }

      return result
    } catch (error) {
      return null
    }
  }

  async logLeave(input: {
    requestId: Hex
    requester: Address
    leaveType: string
    startDate: number
    endDate: number
    leaveDays: number
    reason: string
  }): Promise<Hash> {
    try {
      return await this.walletClient.writeContract({
        address: this.config.contractAddress,
        abi: LEAVE_BOOK_ABI,
        functionName: 'recordLeave',
        args: [
          input.requestId,
          input.requester,
          input.leaveType,
          BigInt(input.startDate),
          BigInt(input.endDate),
          BigInt(input.leaveDays),
          input.reason,
        ],
        account: this.relayerAccount,
        chain: this.chain,
      })
    } catch (error) {
      throw new DomainError(
        error instanceof Error ? error.message : 'Failed to submit LeaveBook recordLeave transaction',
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

  watchLeaveRecorded(handler: (log: LeaveRecordedEvent) => Promise<void> | void) {
    return this.publicClient.watchContractEvent({
      address: this.config.contractAddress,
      abi: LEAVE_BOOK_ABI,
      eventName: 'LeaveRecorded',
      onLogs: (logs) => {
        logs.forEach((log) => {
          handler({
            requestId: log.args.requestId as Hex,
            requester: log.args.requester as Address,
            leaveType: log.args.leaveType as string,
            startDate: log.args.startDate as bigint,
            endDate: log.args.endDate as bigint,
            leaveDays: log.args.leaveDays as bigint,
            reason: log.args.reason as string,
            transactionHash: log.transactionHash,
          })
        })
      },
      onError: (error) => {
        console.warn('[leavebook] event listener error', error)
      },
    })
  }
}

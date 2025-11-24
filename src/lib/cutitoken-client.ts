import type { Address, Hash, Hex, PublicClient, WalletClient } from 'viem'
import { createPublicClient, createWalletClient, defineChain, http } from 'viem'
import { privateKeyToAccount, type PrivateKeyAccount } from 'viem/accounts'

import { getForwarderConfig, type ForwarderConfig } from '../config/forwarder'
import { DomainError } from '../types/errors'

const CUTI_TOKEN_ABI = [
  {
    type: 'function',
    name: 'name',
    inputs: [],
    outputs: [{ name: '', type: 'string' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'symbol',
    inputs: [],
    outputs: [{ name: '', type: 'string' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'decimals',
    inputs: [],
    outputs: [{ name: '', type: 'uint8' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'totalSupply',
    inputs: [],
    outputs: [{ name: '', type: 'uint256' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'balanceOf',
    inputs: [{ name: 'account', type: 'address' }],
    outputs: [{ name: '', type: 'uint256' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'allowance',
    inputs: [
      { name: 'owner', type: 'address' },
      { name: 'spender', type: 'address' },
    ],
    outputs: [{ name: '', type: 'uint256' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'transfer',
    inputs: [
      { name: 'to', type: 'address' },
      { name: 'amount', type: 'uint256' },
    ],
    outputs: [{ name: '', type: 'bool' }],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    name: 'approve',
    inputs: [
      { name: 'spender', type: 'address' },
      { name: 'amount', type: 'uint256' },
    ],
    outputs: [{ name: '', type: 'bool' }],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    name: 'transferFrom',
    inputs: [
      { name: 'from', type: 'address' },
      { name: 'to', type: 'address' },
      { name: 'amount', type: 'uint256' },
    ],
    outputs: [{ name: '', type: 'bool' }],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    name: 'allocateAnnualLeave',
    inputs: [
      { name: 'employee', type: 'address' },
      { name: 'amount', type: 'uint256' },
    ],
    outputs: [],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    name: 'batchAllocateAnnualLeave',
    inputs: [
      { name: 'employees', type: 'address[]' },
      { name: 'amounts', type: 'uint256[]' },
    ],
    outputs: [],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    name: 'transferToTreasury',
    inputs: [
      { name: 'from', type: 'address' },
      { name: 'amount', type: 'uint256' },
    ],
    outputs: [{ name: '', type: 'bool' }],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    name: 'admin',
    inputs: [],
    outputs: [{ name: '', type: 'address' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'treasury',
    inputs: [],
    outputs: [{ name: '', type: 'address' }],
    stateMutability: 'view',
  },
  {
    type: 'event',
    name: 'Transfer',
    inputs: [
      { name: 'from', type: 'address', indexed: true },
      { name: 'to', type: 'address', indexed: true },
      { name: 'value', type: 'uint256', indexed: false },
    ],
  },
  {
    type: 'event',
    name: 'Approval',
    inputs: [
      { name: 'owner', type: 'address', indexed: true },
      { name: 'spender', type: 'address', indexed: true },
      { name: 'value', type: 'uint256', indexed: false },
    ],
  },
  {
    type: 'event',
    name: 'AnnualAllocation',
    inputs: [
      { name: 'employee', type: 'address', indexed: true },
      { name: 'amount', type: 'uint256', indexed: false },
      { name: 'year', type: 'uint256', indexed: false },
    ],
  },
] as const

const buildChain = (config: ForwarderConfig) =>
  defineChain({
    id: config.chainId,
    name: 'CutiToken Chain',
    network: `cutitoken-${config.chainId}`,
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

export type TokenInfo = {
  name: string
  symbol: string
  decimals: number
  totalSupply: bigint
}

export type TransferEvent = {
  from: Address
  to: Address
  value: bigint
  transactionHash: Hash
}

export type AllocationEvent = {
  employee: Address
  amount: bigint
  year: bigint
  transactionHash: Hash
}

export class CutiTokenClient {
  private readonly config: ForwarderConfig
  private readonly chain: ReturnType<typeof buildChain>
  private readonly relayerAccount: PrivateKeyAccount
  private readonly publicClient: PublicClient
  private readonly walletClient: WalletClient
  private readonly tokenAddress: Address

  constructor(tokenAddress: Address, config?: ForwarderConfig) {
    this.config = config ?? getForwarderConfig()
    this.tokenAddress = tokenAddress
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

  async getTokenInfo(): Promise<TokenInfo> {
    try {
      const [name, symbol, decimals, totalSupply] = await Promise.all([
        this.publicClient.readContract({
          address: this.tokenAddress,
          abi: CUTI_TOKEN_ABI,
          functionName: 'name',
        }) as Promise<string>,
        this.publicClient.readContract({
          address: this.tokenAddress,
          abi: CUTI_TOKEN_ABI,
          functionName: 'symbol',
        }) as Promise<string>,
        this.publicClient.readContract({
          address: this.tokenAddress,
          abi: CUTI_TOKEN_ABI,
          functionName: 'decimals',
        }) as Promise<number>,
        this.publicClient.readContract({
          address: this.tokenAddress,
          abi: CUTI_TOKEN_ABI,
          functionName: 'totalSupply',
        }) as Promise<bigint>,
      ])

      return { name, symbol, decimals, totalSupply }
    } catch (error) {
      throw new DomainError(
        error instanceof Error ? error.message : 'Failed to get token info',
        500,
      )
    }
  }

  async balanceOf(account: Address): Promise<bigint> {
    try {
      const balance = await this.publicClient.readContract({
        address: this.tokenAddress,
        abi: CUTI_TOKEN_ABI,
        functionName: 'balanceOf',
        args: [account],
      }) as bigint

      return balance
    } catch (error) {
      throw new DomainError(
        error instanceof Error ? error.message : 'Failed to get token balance',
        500,
      )
    }
  }

  async allowance(owner: Address, spender: Address): Promise<bigint> {
    try {
      const allowance = await this.publicClient.readContract({
        address: this.tokenAddress,
        abi: CUTI_TOKEN_ABI,
        functionName: 'allowance',
        args: [owner, spender],
      }) as bigint

      return allowance
    } catch (error) {
      throw new DomainError(
        error instanceof Error ? error.message : 'Failed to get token allowance',
        500,
      )
    }
  }

  async allocateAnnualLeave(employee: Address, amount: bigint): Promise<Hash> {
    try {
      return await this.walletClient.writeContract({
        address: this.tokenAddress,
        abi: CUTI_TOKEN_ABI,
        functionName: 'allocateAnnualLeave',
        args: [employee, amount],
        account: this.relayerAccount,
        chain: this.chain,
      })
    } catch (error) {
      throw new DomainError(
        error instanceof Error ? error.message : 'Failed to allocate annual leave',
        500,
      )
    }
  }

  async batchAllocateAnnualLeave(employees: Address[], amounts: bigint[]): Promise<Hash> {
    if (employees.length !== amounts.length) {
      throw new DomainError('Employees and amounts arrays must have the same length', 400)
    }

    try {
      return await this.walletClient.writeContract({
        address: this.tokenAddress,
        abi: CUTI_TOKEN_ABI,
        functionName: 'batchAllocateAnnualLeave',
        args: [employees, amounts],
        account: this.relayerAccount,
        chain: this.chain,
      })
    } catch (error) {
      throw new DomainError(
        error instanceof Error ? error.message : 'Failed to batch allocate annual leave',
        500,
      )
    }
  }

  async getAdmin(): Promise<Address> {
    try {
      return await this.publicClient.readContract({
        address: this.tokenAddress,
        abi: CUTI_TOKEN_ABI,
        functionName: 'admin',
      }) as Address
    } catch (error) {
      throw new DomainError(
        error instanceof Error ? error.message : 'Failed to get admin address',
        500,
      )
    }
  }

  async getTreasury(): Promise<Address> {
    try {
      return await this.publicClient.readContract({
        address: this.tokenAddress,
        abi: CUTI_TOKEN_ABI,
        functionName: 'treasury',
      }) as Address
    } catch (error) {
      throw new DomainError(
        error instanceof Error ? error.message : 'Failed to get treasury address',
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

  watchTransfer(handler: (log: TransferEvent) => Promise<void> | void) {
    return this.publicClient.watchContractEvent({
      address: this.tokenAddress,
      abi: CUTI_TOKEN_ABI,
      eventName: 'Transfer',
      onLogs: (logs) => {
        logs.forEach((log) => {
          handler({
            from: log.args.from as Address,
            to: log.args.to as Address,
            value: log.args.value as bigint,
            transactionHash: log.transactionHash,
          })
        })
      },
      onError: (error) => {
        console.warn('[cutitoken] Transfer event listener error', error)
      },
    })
  }

  watchAnnualAllocation(handler: (log: AllocationEvent) => Promise<void> | void) {
    return this.publicClient.watchContractEvent({
      address: this.tokenAddress,
      abi: CUTI_TOKEN_ABI,
      eventName: 'AnnualAllocation',
      onLogs: (logs) => {
        logs.forEach((log) => {
          handler({
            employee: log.args.employee as Address,
            amount: log.args.amount as bigint,
            year: log.args.year as bigint,
            transactionHash: log.transactionHash,
          })
        })
      },
      onError: (error) => {
        console.warn('[cutitoken] AnnualAllocation event listener error', error)
      },
    })
  }
}

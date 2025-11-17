import type { Address, Hash, Hex, PublicClient, WalletClient } from 'viem'
import { createPublicClient, createWalletClient, defineChain, http } from 'viem'
import { privateKeyToAccount, type PrivateKeyAccount } from 'viem/accounts'

import { getForwarderConfig, type ForwarderConfig } from '../config/forwarder'
import { DomainError } from '../types/errors'

const GASLESS_FORWARDER_ABI = [
  {
    type: 'function',
    name: 'getNonce',
    inputs: [{ name: 'signer', type: 'address' }],
    outputs: [{ name: '', type: 'uint256' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'forward',
    inputs: [
      {
        name: 'req',
        type: 'tuple',
        components: [
          { name: 'from', type: 'address' },
          { name: 'to', type: 'address' },
          { name: 'value', type: 'uint256' },
          { name: 'gas', type: 'uint256' },
          { name: 'nonce', type: 'uint256' },
          { name: 'deadline', type: 'uint256' },
          { name: 'data', type: 'bytes' },
        ],
      },
      { name: 'signature', type: 'bytes' },
    ],
    outputs: [],
    stateMutability: 'payable',
  },
  {
    type: 'event',
    name: 'MetaTxExecuted',
    inputs: [
      { name: 'relayer', type: 'address', indexed: true },
      { name: 'signer', type: 'address', indexed: true },
      { name: 'selector', type: 'bytes4', indexed: false },
    ],
  },
] as const

const buildChain = (config: ForwarderConfig) =>
  defineChain({
    id: config.chainId,
    name: 'Forwarder Chain',
    network: `forwarder-${config.chainId}`,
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

export type ForwardRequest = {
  from: Address
  to: Address
  value: bigint
  gas: bigint
  nonce: bigint
  deadline: bigint
  data: Hex
}

export type MetaTxExecutedEvent = {
  relayer: Address
  signer: Address
  selector: Hex
  transactionHash: Hash
}

export class ForwarderClient {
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

  async getNonce(signer: Address): Promise<bigint> {
    return this.publicClient.readContract({
      address: this.config.forwarderAddress,
      abi: GASLESS_FORWARDER_ABI,
      functionName: 'getNonce',
      args: [signer],
    })
  }

  async forward(request: ForwardRequest, signature: Hex): Promise<Hash> {
    try {
      return await this.walletClient.writeContract({
        address: this.config.forwarderAddress,
        abi: GASLESS_FORWARDER_ABI,
        functionName: 'forward',
        args: [
          {
            from: request.from,
            to: request.to,
            value: request.value,
            gas: request.gas,
            nonce: request.nonce,
            deadline: request.deadline,
            data: request.data,
          },
          signature,
        ],
        account: this.relayerAccount,
        chain: this.chain,
      })
    } catch (error) {
      throw new DomainError(
        error instanceof Error ? error.message : 'Failed to forward meta-transaction',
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

  watchMetaTxExecuted(handler: (log: MetaTxExecutedEvent) => Promise<void> | void) {
    return this.publicClient.watchContractEvent({
      address: this.config.forwarderAddress,
      abi: GASLESS_FORWARDER_ABI,
      eventName: 'MetaTxExecuted',
      onLogs: (logs) => {
        logs.forEach((log) => {
          handler({
            relayer: log.args.relayer as Address,
            signer: log.args.signer as Address,
            selector: log.args.selector as Hex,
            transactionHash: log.transactionHash,
          })
        })
      },
      onError: (error) => {
        console.warn('[forwarder] event listener error', error)
      },
    })
  }
}

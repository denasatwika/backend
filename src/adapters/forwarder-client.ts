import type { PublicClient, WalletClient, Address, Hash, Hex } from 'viem'
import { createPublicClient, createWalletClient, defineChain, http, parseAbi } from 'viem'
import { privateKeyToAccount, type PrivateKeyAccount } from 'viem/accounts'
import type { ChainConfig } from '../config/chain'
import { DomainError } from '../types/errors'

export type ForwardRequest = {
  from: Address
  to: Address
  value: bigint
  gas: bigint
  nonce: bigint
  deadline: bigint
  data: Hex
}

const FORWARDER_ABI = parseAbi([
  'function getNonce(address from) view returns (uint256)',
  'function forward((address from,address to,uint256 value,uint256 gas,uint256 nonce,uint256 deadline,bytes data) req, bytes signature) returns (bool, bytes)',
  'error Forwarder__InvalidValue()',
  'error Forwarder__Expired()',
  'error Forwarder__InvalidNonce()',
  'error Forwarder__InvalidSignature()',
  'error Forwarder__CallFailed(bytes4 selector, bytes reason)',
  'error Forwarder__TargetRequired()',
  'error Forwarder__SenderRequired()',
  'error Forwarder__GasTooLow()',
])

export const buildChain = (config: ChainConfig) => {
  const chainId = config.chainId ?? 31337
  const rpc = config.rpcUrl ?? 'http://127.0.0.1:8545'
  return defineChain({
    id: chainId,
    name: 'Local Anvil',
    network: 'anvil',
    nativeCurrency: {
      name: 'Ether',
      symbol: 'ETH',
      decimals: 18,
    },
    rpcUrls: {
      default: { http: [rpc] },
      public: { http: [rpc] },
    },
  })
}

export class ForwarderClient {
  private readonly forwarderAddress: Address
  private readonly publicClient: PublicClient
  private readonly walletClient: WalletClient | null
  private readonly relayerAccount: PrivateKeyAccount | null
  private readonly chain: ReturnType<typeof buildChain>

  constructor(private readonly config: ChainConfig) {
    if (!config.forwarderAddress) {
      throw new DomainError('Forwarder address is not configured', 500)
    }
    if (!config.rpcUrl) {
      throw new DomainError('RPC URL is not configured', 500)
    }

    this.forwarderAddress = config.forwarderAddress
    this.chain = buildChain(config)
    this.publicClient = createPublicClient({
      chain: this.chain,
      transport: http(config.rpcUrl),
    })

    if (config.relayerPrivateKey) {
      const account = privateKeyToAccount(config.relayerPrivateKey)
      this.relayerAccount = account
      this.walletClient = createWalletClient({
        account,
        chain: this.chain,
        transport: http(config.rpcUrl),
      })
    } else {
      this.relayerAccount = null
      this.walletClient = null
    }
  }

  async getNonce(from: Address): Promise<bigint> {
    return this.publicClient.readContract({
      address: this.forwarderAddress,
      abi: FORWARDER_ABI,
      functionName: 'getNonce',
      args: [from],
    })
  }

  async forward(request: ForwardRequest, signature: Hex): Promise<Hash> {
    if (!this.walletClient || !this.relayerAccount) {
      throw new DomainError('Relayer private key is not configured; cannot forward meta-transaction', 500)
    }

    try {
      const hash = await this.walletClient.writeContract({
        address: this.forwarderAddress,
        abi: FORWARDER_ABI,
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
      return hash
    } catch (error) {
      throw new DomainError(error instanceof Error ? error.message : 'Failed to forward meta-transaction', 500)
    }
  }
}

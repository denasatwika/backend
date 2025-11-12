import type { Address, Hex } from 'viem'
import {
  getAddress,
  keccak256,
  recoverTypedDataAddress,
  verifyTypedData,
  createWalletClient,
  type WalletClient,
  http,
} from 'viem'
import { privateKeyToAccount, type PrivateKeyAccount } from 'viem/accounts'
import { getChainConfig } from '../config/chain'
import { ForwarderClient, type ForwardRequest, buildChain } from '../adapters/forwarder-client'
import { DomainError } from '../types/errors'

const DEFAULT_DOMAIN_NAME = 'GaslessForwarder'
const DEFAULT_DOMAIN_VERSION = '1'
const DEFAULT_DEADLINE_SECONDS = 60 * 60 // 1 hour
const DEFAULT_GAS_LIMIT = 500_000n
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000'

const FORWARD_REQUEST_TYPES = {
  ForwardRequest: [
    { name: 'from', type: 'address' },
    { name: 'to', type: 'address' },
    { name: 'value', type: 'uint256' },
    { name: 'gas', type: 'uint256' },
    { name: 'nonce', type: 'uint256' },
    { name: 'deadline', type: 'uint256' },
    { name: 'dataHash', type: 'bytes32' },
  ],
} as const

type SerializedForwardRequest = {
  from: Address
  to: Address
  value: string
  gas: string
  nonce: string
  deadline: string
  data: Hex
}

type ForwardMessage = {
  from: Address
  to: Address
  value: bigint
  gas: bigint
  nonce: bigint
  deadline: bigint
  dataHash: Hex
}

type SerializedForwardMessage = {
  from: Address
  to: Address
  value: string
  gas: string
  nonce: string
  deadline: string
  dataHash: Hex
}

export class MetaTransactionService {
  private readonly config = getChainConfig()
  private readonly forwarder: ForwarderClient | null
  private readonly relayerAccount: PrivateKeyAccount | null
  private readonly walletClient: WalletClient | null
  private readonly chain = buildChain(this.config)
  private readonly simpleNonces = new Map<string, bigint>()

  constructor(forwarder?: ForwarderClient) {
    const hasForwarder =
      !!this.config.forwarderAddress && this.config.forwarderAddress !== ZERO_ADDRESS
    this.forwarder = hasForwarder ? forwarder ?? new ForwarderClient(this.config) : null

    if (this.config.relayerPrivateKey && this.config.rpcUrl) {
      const account = privateKeyToAccount(this.config.relayerPrivateKey)
      this.relayerAccount = account
      this.walletClient = createWalletClient({
        account,
        chain: this.chain,
        transport: http(this.config.rpcUrl),
      })
    } else {
      this.relayerAccount = null
      this.walletClient = null
    }
  }

  private ensureChainId() {
    const { chainId } = this.config
    if (!chainId) {
      throw new DomainError('Chain configuration is missing a chain ID.', 500)
    }
    return chainId
  }

  private buildDomain(target?: Address) {
    const chainId = this.ensureChainId()
    const verifyingContract = this.forwarder
      ? (this.config.forwarderAddress as Address)
      : target ?? (this.config.leaveCoreAddress as Address | undefined)
    if (!verifyingContract) {
      throw new DomainError('Verifying contract is not configured', 500)
    }
    return {
      name: DEFAULT_DOMAIN_NAME,
      version: DEFAULT_DOMAIN_VERSION,
      chainId,
      verifyingContract,
    }
  }

  private toForwardRequest(input: {
    from: Address
    to: Address
    gas: bigint
    value: bigint
    nonce: bigint
    deadline: bigint
    data: Hex
  }): ForwardRequest {
    return {
      from: input.from,
      to: input.to,
      value: input.value,
      gas: input.gas,
      nonce: input.nonce,
      deadline: input.deadline,
      data: input.data,
    }
  }

  private serializeRequest(request: ForwardRequest): SerializedForwardRequest {
    return {
      from: request.from,
      to: request.to,
      value: request.value.toString(),
      gas: request.gas.toString(),
      nonce: request.nonce.toString(),
      deadline: request.deadline.toString(),
      data: request.data,
    }
  }

  private buildMessage(request: ForwardRequest): ForwardMessage {
    return {
      from: request.from,
      to: request.to,
      value: request.value,
      gas: request.gas,
      nonce: request.nonce,
      deadline: request.deadline,
      dataHash: keccak256(request.data),
    }
  }

  private serializeMessage(message: ForwardMessage): SerializedForwardMessage {
    return {
      from: message.from,
      to: message.to,
      value: message.value.toString(),
      gas: message.gas.toString(),
      nonce: message.nonce.toString(),
      deadline: message.deadline.toString(),
      dataHash: message.dataHash,
    }
  }

  private getSimpleNonce(address: Address): bigint {
    const key = address.toLowerCase()
    if (!this.simpleNonces.has(key)) {
      this.simpleNonces.set(key, 0n)
    }
    return this.simpleNonces.get(key) ?? 0n
  }

  private assertSimpleNonce(address: Address, nonce: bigint) {
    const key = address.toLowerCase()
    const expected = this.simpleNonces.get(key) ?? 0n
    if (nonce !== expected) {
      throw new DomainError(`Invalid nonce for ${address}. Expected ${expected}, got ${nonce}`, 400)
    }
  }

  private bumpSimpleNonce(address: Address) {
    const key = address.toLowerCase()
    const next = (this.simpleNonces.get(key) ?? 0n) + 1n
    this.simpleNonces.set(key, next)
  }

  private normaliseAddress(value?: Address | string): Address {
    if (!value) {
      throw new DomainError('Address is required for meta-transaction preparation', 400)
    }
    return getAddress(value as Address)
  }

  private parseBigInt(input: string | number | bigint | undefined, fallback: bigint): bigint {
    if (typeof input === 'bigint') return input
    if (typeof input === 'number') return BigInt(input)
    if (typeof input === 'string' && input.trim().length > 0) {
      if (input.startsWith('0x')) {
        return BigInt(input)
      }
      return BigInt(input)
    }
    return fallback
  }

  private computeDefaultDeadline(): bigint {
    const now = BigInt(Math.floor(Date.now() / 1000))
    return now + BigInt(DEFAULT_DEADLINE_SECONDS)
  }

  async prepare(input: {
    from: string
    to: string
    data: Hex
    gas?: string | number | bigint
    value?: string | number | bigint
    deadline?: string | number | bigint
  }) {
    const from = this.normaliseAddress(input.from)
    const to = this.normaliseAddress(input.to)
    const gas = this.parseBigInt(input.gas, DEFAULT_GAS_LIMIT)
    const value = this.parseBigInt(input.value, 0n)
    const nonce = this.forwarder ? await this.forwarder.getNonce(from) : this.getSimpleNonce(from)
    const deadline = this.parseBigInt(input.deadline, this.computeDefaultDeadline())

    const request = this.toForwardRequest({
      from,
      to,
      gas,
      value,
      nonce,
      deadline,
      data: input.data,
    })

    const message = this.buildMessage(request)

    return {
      domain: this.buildDomain(request.to),
      types: FORWARD_REQUEST_TYPES,
      primaryType: 'ForwardRequest' as const,
      message: this.serializeMessage(message),
      request: this.serializeRequest(request),
    }
  }

  async submit(input: { request: SerializedForwardRequest; signature: Hex }) {
    const request: ForwardRequest = {
      from: this.normaliseAddress(input.request.from),
      to: this.normaliseAddress(input.request.to),
      value: this.parseBigInt(input.request.value, 0n),
      gas: this.parseBigInt(input.request.gas, 0n),
      nonce: this.parseBigInt(input.request.nonce, 0n),
      deadline: this.parseBigInt(input.request.deadline, this.computeDefaultDeadline()),
      data: input.request.data,
    }

    const message = this.buildMessage(request)
    const signature = input.signature as Hex
    const domain = this.buildDomain(request.to)

    const isValid = await verifyTypedData({
      address: request.from,
      domain,
      types: FORWARD_REQUEST_TYPES,
      primaryType: 'ForwardRequest',
      message,
      signature,
    })

    if (!isValid) {
      let recovered: Address | null = null
      try {
        recovered = await recoverTypedDataAddress({
          domain,
          types: FORWARD_REQUEST_TYPES,
          primaryType: 'ForwardRequest',
          message,
          signature,
        })
      } catch (error) {
        console.warn('[meta:submit] Failed to recover ForwardRequest signer', error)
      }

      console.warn('[meta:submit] Invalid ForwardRequest signature', {
        expected: request.from,
        recovered,
        request,
      })

      const normalizedExpected = request.from.toLowerCase()
      const normalizedRecovered = recovered?.toLowerCase()
      const mismatch = normalizedRecovered && normalizedRecovered !== normalizedExpected
      const detail = mismatch
        ? `ForwardRequest must be signed by ${request.from}, but ${recovered} produced the signature.`
        : 'Invalid signature for ForwardRequest'

      throw new DomainError(detail, 400)
    }

    if (this.forwarder) {
      const txHash = await this.forwarder.forward(request, signature)
      return { txHash }
    }

    this.assertSimpleNonce(request.from, request.nonce)
    const txHash = await this.submitDirect(request)
    this.bumpSimpleNonce(request.from)
    return { txHash }
  }

  private async submitDirect(request: ForwardRequest) {
    if (!this.walletClient || !this.relayerAccount) {
      throw new DomainError('Relayer private key or RPC URL not configured; cannot submit transaction', 500)
    }

    try {
      const hash = await this.walletClient.sendTransaction({
        account: this.relayerAccount,
        chain: this.chain,
        to: request.to,
        data: request.data,
        gas: request.gas,
        value: request.value,
      })
      return hash
    } catch (error) {
      throw new DomainError(error instanceof Error ? error.message : 'Failed to submit transaction', 500)
    }
  }
}

export type MetaPrepareResponse = Awaited<ReturnType<MetaTransactionService['prepare']>>

import type { Address, Hex } from 'viem'
import { getAddress, keccak256, recoverTypedDataAddress, verifyTypedData } from 'viem'
import { getChainConfig } from '../config/chain'
import { ForwarderClient, type ForwardRequest } from '../adapters/forwarder-client'
import { DomainError } from '../types/errors'

const DEFAULT_DOMAIN_NAME = 'GaslessForwarder'
const DEFAULT_DOMAIN_VERSION = '1'
const DEFAULT_DEADLINE_SECONDS = 60 * 60 // 1 hour
const DEFAULT_GAS_LIMIT = 500_000n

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
  private readonly forwarder: ForwarderClient

  constructor(forwarder?: ForwarderClient) {
    this.forwarder = forwarder ?? new ForwarderClient(this.config)
  }

  private ensureConfig() {
    const { chainId, forwarderAddress } = this.config
    if (!chainId || !forwarderAddress) {
      throw new DomainError('Chain configuration is missing. Check chain ID and forwarder address.', 500)
    }
    return { chainId, forwarderAddress }
  }

  private buildDomain() {
    const { chainId, forwarderAddress } = this.ensureConfig()
    return {
      name: DEFAULT_DOMAIN_NAME,
      version: DEFAULT_DOMAIN_VERSION,
      chainId,
      verifyingContract: forwarderAddress,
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

  private serializeMessage(request: ForwardRequest): SerializedForwardMessage {
    return {
      from: request.from,
      to: request.to,
      value: request.value.toString(),
      gas: request.gas.toString(),
      nonce: request.nonce.toString(),
      deadline: request.deadline.toString(),
      dataHash: keccak256(request.data),
    }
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
    const nonce = await this.forwarder.getNonce(from)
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

    return {
      domain: this.buildDomain(),
      types: FORWARD_REQUEST_TYPES,
      primaryType: 'ForwardRequest' as const,
      message: this.serializeMessage(request),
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

    const message = this.serializeMessage(request)
    const signature = input.signature as Hex
    const domain = this.buildDomain()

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

    const txHash = await this.forwarder.forward(request, signature)
    return { txHash }
  }
}

export type MetaPrepareResponse = Awaited<ReturnType<MetaTransactionService['prepare']>>

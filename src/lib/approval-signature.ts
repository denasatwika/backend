import { randomBytes } from 'node:crypto'
import { randomUUID } from 'node:crypto'

import { and, eq } from 'drizzle-orm'
import { keccak256, parseSignature, stringToBytes, verifyTypedData } from 'viem'

import { db, type DB } from '../db/db'
import { authNonces } from '../db/schema'
import type { RequestTypeValue } from './requester'

export type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0]
export type Executor = DB | Transaction

const DEFAULT_CHAIN_ID = Number(Bun.env.EIP712_CHAIN_ID ?? '4818')
const DEFAULT_DOMAIN_NAME = Bun.env.EIP712_DOMAIN_NAME ?? 'MyBaliola Approvals'
const DEFAULT_DOMAIN_VERSION = Bun.env.EIP712_DOMAIN_VERSION ?? '1'
const normalizeContractAddress = (value: string): `0x${string}` =>
  (value.startsWith('0x') ? value : `0x${value}`) as `0x${string}`

const DEFAULT_VERIFYING_CONTRACT = normalizeContractAddress(
  Bun.env.EIP712_VERIFYING_CONTRACT ?? '0x0000000000000000000000000000000000000000',
)

const CHALLENGE_TTL_SECONDS = Number(Bun.env.APPROVAL_CHALLENGE_TTL ?? `${5 * 24 * 60 * 60}`)
const APPROVAL_PREFIX = 'APPROVAL:'

const ensureHex = (value: string): `0x${string}` =>
  (value.startsWith('0x') ? value : `0x${value}`) as `0x${string}`

const EMPTY_HASH = keccak256(new Uint8Array())

export const decisionDomain = {
  name: DEFAULT_DOMAIN_NAME,
  version: DEFAULT_DOMAIN_VERSION,
  chainId: DEFAULT_CHAIN_ID,
  verifyingContract: DEFAULT_VERIFYING_CONTRACT,
} as const

export const decisionTypes = {
  Decision: [
    { name: 'approvalId', type: 'string' },
    { name: 'requestType', type: 'string' },
    { name: 'decision', type: 'string' },
    { name: 'commentsHash', type: 'bytes32' },
    { name: 'signer', type: 'address' },
    { name: 'issuedAt', type: 'uint256' },
    { name: 'expiresAt', type: 'uint256' },
    { name: 'nonce', type: 'bytes32' },
  ],
} as const

type DecisionMessage = {
  approvalId: string
  requestType: RequestTypeValue
  decision: string
  commentsHash: `0x${string}`
  signer: `0x${string}`
  issuedAt: bigint
  expiresAt: bigint
  nonce: `0x${string}`
}

const randomNonceHex = () => `0x${randomBytes(32).toString('hex')}` as const

const buildMessage = (input: {
  approvalId: string
  requestType: RequestTypeValue
  decision: string
  commentsHash: `0x${string}`
  signer: `0x${string}`
  issuedAt: number
  expiresAt: number
  nonce: `0x${string}`
}): DecisionMessage => ({
  approvalId: input.approvalId,
  requestType: input.requestType,
  decision: input.decision,
  commentsHash: input.commentsHash,
  signer: input.signer,
  issuedAt: BigInt(input.issuedAt),
  expiresAt: BigInt(input.expiresAt),
  nonce: input.nonce,
})

const challengeMessage = (opts: {
  approvalId: string
  requestType: RequestTypeValue
  signer: `0x${string}`
  nonce: `0x${string}`
  issuedAt: number
  expiresAt: number
}) =>
  buildMessage({
    approvalId: opts.approvalId,
    requestType: opts.requestType,
    decision: 'PENDING',
    commentsHash: EMPTY_HASH,
    signer: opts.signer,
    issuedAt: opts.issuedAt,
    expiresAt: opts.expiresAt,
    nonce: opts.nonce,
  })

export const hashComments = (value: string | null | undefined): `0x${string}` => {
  if (!value) return EMPTY_HASH
  return keccak256(stringToBytes(value))
}

type ChallengeRow = typeof authNonces.$inferSelect

const packChallengeMessage = (approvalId: string, issuedAt: number) => `${APPROVAL_PREFIX}${approvalId}:${issuedAt}`

const unpackChallengeMessage = (message: string) => {
  if (!message.startsWith(APPROVAL_PREFIX)) return null
  const rest = message.slice(APPROVAL_PREFIX.length)
  const [approvalId, issuedAtRaw] = rest.split(':')
  if (!approvalId || !issuedAtRaw) return null
  const issuedAt = Number(issuedAtRaw)
  if (!Number.isFinite(issuedAt)) return null
  return { approvalId, issuedAt }
}

const fetchChallengeRow = async (
  executor: Executor,
  params: {
    walletAddress: string
    approvalId: string
    nonce: `0x${string}`
  },
): Promise<(ChallengeRow & { issuedAt: number }) | null> => {
  const [row] = await executor
    .select()
    .from(authNonces)
    .where(
      and(
        eq(authNonces.walletAddress, params.walletAddress),
        eq(authNonces.nonce, params.nonce),
      ),
    )
  if (!row) return null
  const payload = unpackChallengeMessage(row.message)
  if (!payload || payload.approvalId !== params.approvalId) return null
  return Object.assign(row, { issuedAt: payload.issuedAt })
}

export const issueApprovalChallenge = async (
  executor: Executor,
  params: { walletAddress: string; approvalId: string; requestType: RequestTypeValue },
) => {
  const nonce = randomNonceHex()
  const issuedAt = Math.floor(Date.now() / 1000)
  const expiresAt = Math.floor(Date.now() / 1000) + CHALLENGE_TTL_SECONDS
  const walletAddress = params.walletAddress.toLowerCase()

  await executor.insert(authNonces).values({
    id: randomUUID(),
    walletAddress,
    nonce,
    message: packChallengeMessage(params.approvalId, issuedAt),
    expiresAt: new Date(expiresAt * 1000),
  })

  return {
    domain: decisionDomain,
    types: decisionTypes,
    message: challengeMessage({
      approvalId: params.approvalId,
      requestType: params.requestType,
      signer: walletAddress as `0x${string}`,
      nonce,
      issuedAt,
      expiresAt,
    }),
    nonce,
    issuedAt,
    expiresAt,
  }
}

export const verifyApprovalSignature = async (
  executor: Executor,
  params: {
    walletAddress: string
    approvalId: string
    requestType: RequestTypeValue
    decision: 'APPROVED' | 'REJECTED'
    comments: string | undefined
    signature: `0x${string}`
    nonce: `0x${string}`
  },
) => {
  const walletAddress = params.walletAddress.toLowerCase() as `0x${string}`
  const nonce = ensureHex(params.nonce)
  const signature = ensureHex(params.signature)

  const challenge = await fetchChallengeRow(executor, {
    walletAddress,
    approvalId: params.approvalId,
    nonce,
  })
  if (!challenge) {
    throw new Error('Challenge not found or already used')
  }
  if (challenge.usedAt) {
    throw new Error('Challenge already consumed')
  }
  if (challenge.expiresAt <= new Date()) {
    throw new Error('Challenge expired')
  }

  const expiresAtSeconds = Math.floor(challenge.expiresAt.getTime() / 1000)
  const issuedAtSeconds = challenge.issuedAt
  const commentsHash = hashComments(params.comments)

  const message = buildMessage({
    approvalId: params.approvalId,
    requestType: params.requestType,
    decision: params.decision,
    commentsHash,
    signer: walletAddress,
    issuedAt: issuedAtSeconds,
    expiresAt: expiresAtSeconds,
    nonce,
  })

  const valid = await verifyTypedData({
    domain: decisionDomain,
    types: decisionTypes,
    primaryType: 'Decision',
    message,
    address: walletAddress,
    signature,
  })

  if (!valid) {
    throw new Error('Invalid signature')
  }

  const { r, s, v } = parseSignature(signature)

  await executor
    .update(authNonces)
    .set({ usedAt: new Date() })
    .where(eq(authNonces.id, challenge.id))

  return {
    expiresAt: expiresAtSeconds,
    issuedAt: issuedAtSeconds,
    commentsHash,
    signature: {
      r,
      s,
      v: Number(v),
    },
  }
}

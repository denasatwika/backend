import { z } from 'zod'
import { getAddress, type Address, type Hex } from 'viem'

import { getEnv } from './env'

const addressSchema = z
  .string()
  .regex(/^0x[0-9a-fA-F]{40}$/, 'Expected 20-byte hex address with 0x prefix')

const privateKeySchema = z
  .string()
  .regex(/^0x[0-9a-fA-F]{64}$/, 'Expected 32-byte hex private key with 0x prefix')

const configSchema = z.object({
  rpcUrl: z.string().url(),
  chainId: z.number().int().positive(),
  contractAddress: addressSchema,
  relayerPrivateKey: privateKeySchema,
  relayerAddress: addressSchema,
})

export type LeaveBookConfig = {
  rpcUrl: string
  chainId: number
  contractAddress: Address
  relayerPrivateKey: Hex
  relayerAddress: Address
}

let cachedConfig: LeaveBookConfig | null = null

export const getLeaveBookConfig = (): LeaveBookConfig => {
  if (cachedConfig) {
    return cachedConfig
  }

  const env = getEnv()
  const parsed = configSchema.safeParse({
    rpcUrl: env.RPC_URL,
    chainId: env.CHAIN_ID,
    contractAddress: env.LEAVEBOOK_ADDRESS ?? env.LEAVE_CORE_ADDRESS,
    relayerPrivateKey: env.RELAYER_PRIVATE_KEY,
    relayerAddress: env.RELAYER_ADDRESS,
  })

  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'value'} ${issue.message}`)
      .join('; ')
    throw new Error(`Invalid LeaveBook chain configuration: ${detail}`)
  }

  const { rpcUrl, chainId, contractAddress, relayerPrivateKey, relayerAddress } = parsed.data
  cachedConfig = {
    rpcUrl,
    chainId,
    contractAddress: getAddress(contractAddress as Address),
    relayerPrivateKey: relayerPrivateKey as Hex,
    relayerAddress: getAddress(relayerAddress as Address),
  }

  return cachedConfig
}

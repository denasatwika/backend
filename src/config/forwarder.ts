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
  forwarderAddress: addressSchema,
  leaveCoreAddress: addressSchema,
  companyMultisigAddress: addressSchema,
  relayerPrivateKey: privateKeySchema,
  relayerAddress: addressSchema,
})

export type ForwarderConfig = {
  rpcUrl: string
  chainId: number
  forwarderAddress: Address
  leaveCoreAddress: Address
  companyMultisigAddress: Address
  relayerPrivateKey: Hex
  relayerAddress: Address
}

let cachedConfig: ForwarderConfig | null = null

export const getForwarderConfig = (): ForwarderConfig => {
  if (cachedConfig) {
    return cachedConfig
  }

  const env = getEnv()
  const parsed = configSchema.safeParse({
    rpcUrl: env.RPC_URL,
    chainId: env.CHAIN_ID,
    forwarderAddress: env.FORWARDER_ADDRESS,
    leaveCoreAddress: env.LEAVE_CORE_ADDRESS,
    companyMultisigAddress: env.COMPANY_MULTISIG_ADDRESS,
    relayerPrivateKey: env.RELAYER_PRIVATE_KEY,
    relayerAddress: env.RELAYER_ADDRESS,
  })

  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'value'} ${issue.message}`)
      .join('; ')
    throw new Error(`Invalid Forwarder configuration: ${detail}`)
  }

  const { rpcUrl, chainId, forwarderAddress, leaveCoreAddress, companyMultisigAddress, relayerPrivateKey, relayerAddress } = parsed.data
  cachedConfig = {
    rpcUrl,
    chainId,
    forwarderAddress: getAddress(forwarderAddress as Address),
    leaveCoreAddress: getAddress(leaveCoreAddress as Address),
    companyMultisigAddress: getAddress(companyMultisigAddress as Address),
    relayerPrivateKey: relayerPrivateKey as Hex,
    relayerAddress: getAddress(relayerAddress as Address),
  }

  return cachedConfig
}

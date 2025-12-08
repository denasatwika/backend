import { z } from '@hono/zod-openapi'
import type { Context } from 'hono'

import { getChainConfig } from '../config/chain'
import { MetaTransactionService } from '../services/meta-transaction.service'

const addressSchema = z
  .string()
  .regex(/^0x[0-9a-fA-F]{40}$/, 'Expected checksummed address starting with 0x')

const hexSchema = z
  .string()
  .regex(/^0x[0-9a-fA-F]*$/, 'Expected hex string with 0x prefix')

const bigintLike = z.union([z.string(), z.number(), z.bigint()])

export const ChainConfigResponseSchema = z.object({
  rpcUrl: z.string().nullable(),
  chainId: z.number().nullable(),
  forwarderAddress: z.string().nullable(),
  leaveCoreAddress: z.string().nullable(),
  companyMultisigAddress: z.string().nullable(),
  relayerAddress: z.string().nullable(),
  cutiTokenAddress: z.string().nullable(),
})

export const MetaPrepareRequestSchema = z.object({
  from: addressSchema,
  to: addressSchema,
  gas: bigintLike,
  value: bigintLike.optional(),
  deadline: bigintLike.optional(),
  data: hexSchema,
})

export const ForwardRequestRequestSchema = z.object({
  from: addressSchema,
  to: addressSchema,
  value: z.string(),
  gas: z.string(),
  nonce: z.string(),
  deadline: z.string(),
  data: hexSchema,
})

export const ForwardRequestMessageSchema = z.object({
  from: addressSchema,
  to: addressSchema,
  value: z.string(),
  gas: z.string(),
  nonce: z.string(),
  deadline: z.string(),
  dataHash: hexSchema,
})

export const MetaPrepareResponseSchema = z.object({
  domain: z.object({
    name: z.string(),
    version: z.string(),
    chainId: z.number(),
    verifyingContract: addressSchema,
  }),
  types: z.object({
    ForwardRequest: z
      .array(
        z.object({
          name: z.string(),
          type: z.string(),
        }),
      )
      .nonempty(),
  }),
  primaryType: z.literal('ForwardRequest'),
  message: ForwardRequestMessageSchema,
  request: ForwardRequestRequestSchema,
})

export const MetaSubmitRequestSchema = z.object({
  request: ForwardRequestRequestSchema,
  signature: hexSchema,
})

export const MetaSubmitResponseSchema = z.object({
  txHash: hexSchema,
})

export class MetaController {
  private readonly service: MetaTransactionService

  constructor(service?: MetaTransactionService) {
    this.service = service ?? new MetaTransactionService()
  }

  config = async (c: Context) => {
    const config = getChainConfig()
    return c.json(
      ChainConfigResponseSchema.parse({
        rpcUrl: config.rpcUrl ?? null,
        chainId: config.chainId ?? null,
        forwarderAddress: config.forwarderAddress ?? null,
        leaveCoreAddress: config.leaveCoreAddress ?? null,
        companyMultisigAddress: config.companyMultisigAddress ?? null,
        relayerAddress: config.relayerAddress ?? null,
        cutiTokenAddress: config.cutiTokenAddress ?? null,
      }),
    )
  }

  prepare = async (c: Context) => {
    const payload =
      (c.req as any).valid?.('json') ?? MetaPrepareRequestSchema.parse(await c.req.json())
    const result = await this.service.prepare(payload)
    return c.json(MetaPrepareResponseSchema.parse(result))
  }

  submit = async (c: Context) => {
    const payload =
      (c.req as any).valid?.('json') ?? MetaSubmitRequestSchema.parse(await c.req.json())
    const result = await this.service.submit(payload)
    return c.json(MetaSubmitResponseSchema.parse(result))
  }
}

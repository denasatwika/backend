import { afterAll, beforeAll, expect, test } from 'bun:test'
import { createAnvil, type Anvil } from '@viem/anvil'
import { newDb } from 'pg-mem'
import { drizzle } from 'drizzle-orm/node-postgres'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import solc from 'solc'
import { createWalletClient, createPublicClient, defineChain, http, toHex, type Abi, type Hex } from 'viem'
import { mnemonicToAccount } from 'viem/accounts'
import { randomUUID } from 'node:crypto'

import * as schema from '../../src/db/schema'
import { LeaveChainService } from '../../src/services/leave-chain.service'
import { LeaveBookClient } from '../../src/lib/leavebook-client'
import type { LeaveBookConfig } from '../../src/config/leavebook'
import { LeaveChainEventWatcher, LeaveChainRelayerWorker } from '../../src/workers/leave-chain-workers'

const __dirname = dirname(fileURLToPath(import.meta.url))
const MIGRATIONS_DIR = join(__dirname, '../../src/db/drizzle')
const TEST_CHAIN_ID = 31337
const TEST_MNEMONIC = 'test test test test test test test test test test test junk'

const testChain = defineChain({
  id: TEST_CHAIN_ID,
  network: 'anvil',
  name: 'Anvil',
  nativeCurrency: {
    name: 'Ether',
    symbol: 'ETH',
    decimals: 18,
  },
  rpcUrls: {
    default: { http: ['http://127.0.0.1:8545'] },
    public: { http: ['http://127.0.0.1:8545'] },
  },
})

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

type TestContext = {
  anvil: Anvil
  rpcUrl: string
}

const context: TestContext = {
  anvil: createAnvil({
    port: 9545,
    chainId: TEST_CHAIN_ID,
    mnemonic: TEST_MNEMONIC,
    accounts: 10,
    balance: 10_000n,
    blockTime: 1,
  }),
  rpcUrl: '',
}

beforeAll(async () => {
  await context.anvil.start()
  context.rpcUrl = `http://${context.anvil.host}:${context.anvil.port}`
})

afterAll(async () => {
  await context.anvil.stop()
})

async function createTestDatabase() {
  const mem = newDb({ autoCreateForeignKeyIndices: true })
  mem.public.registerFunction({
    name: 'gen_random_uuid',
    returns: 'uuid',
    implementation: () => randomUUID(),
  })
  const adapter = mem.adapters.createPg()
  const pool = new adapter.Pool()
  const parserFactory = () => (value: unknown) => value
  if (adapter.Client && typeof adapter.Client.prototype.getTypeParser !== 'function') {
    adapter.Client.prototype.getTypeParser = parserFactory
  }
  if (typeof (pool as any).getTypeParser !== 'function') {
    ;(pool as any).getTypeParser = parserFactory
  }
  const originalConnect = pool.connect.bind(pool)
  pool.connect = async (...args: any[]) => {
    const client = await originalConnect(...args)
    if (typeof (client as any).getTypeParser !== 'function') {
      ;(client as any).getTypeParser = parserFactory
    }
    return client
  }
  const migrationFiles = readdirSync(MIGRATIONS_DIR)
    .filter((file) => file.endsWith('.sql'))
    .sort()
  for (const file of migrationFiles) {
    const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf8')
    const statements = sql.split('--> statement-breakpoint')
    for (const statement of statements) {
      const trimmed = statement.trim()
      if (!trimmed) continue
      await pool.query(trimmed)
    }
  }
  const database = drizzle(pool, {
    schema: { ...schema },
    casing: 'snake_case',
  })
  return {
    db: database,
    dispose: async () => {
      await pool.end()
    },
  }
}

function compileLeaveBook(): { abi: Abi; bytecode: Hex } {
  const source = `
  // SPDX-License-Identifier: MIT
  pragma solidity ^0.8.24;

  event LeaveRecorded(bytes32 indexed requestId, address indexed requester, string leaveType, uint64 startDate, uint64 endDate, uint32 leaveDays, string reason);

  contract LeaveBook {
    mapping(bytes32 => bool) public processed;

    function recordLeave(bytes32 requestId, address requester, string calldata leaveType, uint64 startDate, uint64 endDate, uint32 leaveDays, string calldata reason) external {
      require(!processed[requestId], "already processed");
      processed[requestId] = true;
      emit LeaveRecorded(requestId, requester, leaveType, startDate, endDate, leaveDays, reason);
    }
  }
  `
  const input = {
    language: 'Solidity',
    sources: {
      'LeaveBook.sol': { content: source },
    },
    settings: {
      outputSelection: {
        '*': {
          '*': ['abi', 'evm.bytecode'],
        },
      },
    },
  }
  const output = JSON.parse(solc.compile(JSON.stringify(input)))
  const contract = output.contracts['LeaveBook.sol'].LeaveBook
  if (!contract?.abi || !contract?.evm?.bytecode?.object) {
    throw new Error('Failed to compile LeaveBook contract')
  }
  return {
    abi: contract.abi as Abi,
    bytecode: (`0x${contract.evm.bytecode.object}`) as Hex,
  }
}

test('leave meta request prepare → submit → confirm flow', async () => {
  const { db, dispose } = await createTestDatabase()
  const rpcUrl = context.rpcUrl
  const chain = defineChain({
    ...testChain,
    rpcUrls: {
      default: { http: [rpcUrl] },
      public: { http: [rpcUrl] },
    },
  })

  const relayerAccount = mnemonicToAccount(TEST_MNEMONIC, { accountIndex: 0 })
  const requesterAccount = mnemonicToAccount(TEST_MNEMONIC, { accountIndex: 1 })
  const relayerClient = createWalletClient({
    account: relayerAccount,
    chain,
    transport: http(rpcUrl),
  })
  const publicClient = createPublicClient({
    chain,
    transport: http(rpcUrl),
  })
  const requesterClient = createWalletClient({
    account: requesterAccount,
    chain,
    transport: http(rpcUrl),
  })

  const { abi, bytecode } = compileLeaveBook()

  const deploymentHash = await relayerClient.deployContract({
    abi,
    bytecode,
  })
  const deploymentReceipt = await publicClient.waitForTransactionReceipt({
    hash: deploymentHash,
  })
  const contractAddress = deploymentReceipt.contractAddress
  if (!contractAddress) {
    throw new Error('Contract deployment failed')
  }

  const relayerPrivateKey = toHex(relayerAccount.getHdKey().privateKey!) as Hex

  const leaveBookConfig: LeaveBookConfig = {
    rpcUrl,
    chainId: TEST_CHAIN_ID,
    contractAddress,
    relayerPrivateKey,
    relayerAddress: relayerAccount.address,
  }

  const leaveBookClient = new LeaveBookClient(leaveBookConfig)
  const service = new LeaveChainService({ db, client: leaveBookClient, config: leaveBookConfig })
  const worker = new LeaveChainRelayerWorker({ db, client: leaveBookClient })
  const watcher = new LeaveChainEventWatcher({ db, client: leaveBookClient })
  watcher.start()

  try {
    const requestId = (`0x${'11'.repeat(32)}`) as Hex

    const prepared = await service.prepare({
      requester: requesterAccount.address,
      requestId,
      leaveType: 'Cuti',
      startDate: '2025-01-01',
      endDate: '2025-01-03',
      leaveDays: 3,
      reason: 'Testing leave',
    })

    const signature = await requesterClient.signTypedData({
      account: requesterAccount,
      domain: prepared.domain,
      types: prepared.types,
      primaryType: prepared.primaryType,
      message: {
        ...prepared.message,
        startDate: BigInt(prepared.message.startDate),
        endDate: BigInt(prepared.message.endDate),
        leaveDays: BigInt(prepared.message.leaveDays),
        deadline: BigInt(prepared.message.deadline),
      },
    })

    const submitResult = await service.submit({ id: prepared.id, signature })
    expect(submitResult.status).toBe('QUEUED')

    await worker.runSendNow()
    await wait(200)
    await worker.runConfirmNow()
    await wait(200)

    const rows = await db.select().from(schema.leaveChainRequests)
    expect(rows).toHaveLength(1)
    expect(rows[0].status).toBe('CONFIRMED')
    expect(rows[0].signature).toBe(signature)
    expect(rows[0].txHash).toBeTruthy()
    expect(rows[0].confirmedAt).toBeTruthy()
    expect(rows[0].leaveType).toBe('Cuti')
    expect(rows[0].leaveDays).toBe(3)
    expect(rows[0].reason).toBe('Testing leave')

    const processed = await leaveBookClient.processed(requestId)
    expect(processed).toBe(true)
  } finally {
    watcher.stop()
    await dispose()
  }
})

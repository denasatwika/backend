#!/usr/bin/env bun
/**
 * Verify all services are ready for end-to-end testing
 *
 * Checks:
 * - Anvil blockchain
 * - SimpleLeaveBook contract deployment
 * - PostgreSQL database
 * - Backend API health
 * - Test data existence
 */

import { createPublicClient, http, getAddress } from 'viem'

async function checkAnvil() {
  console.log('🔗 Checking Anvil...')
  try {
    const client = createPublicClient({
      transport: http('http://127.0.0.1:8545'),
    })
    const chainId = await client.getChainId()
    const blockNumber = await client.getBlockNumber()
    console.log(`  ✅ Anvil running (Chain ID: ${chainId}, Block: ${blockNumber})`)
    return true
  } catch (error) {
    console.log('  ❌ Anvil not accessible')
    console.log('     Start with: anvil --port 8545')
    return false
  }
}

async function checkContract() {
  console.log('\n📜 Checking SimpleLeaveBook contract...')
  try {
    const contractAddress = process.env.LEAVEBOOK_ADDRESS || '0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512'
    const client = createPublicClient({
      transport: http('http://127.0.0.1:8545'),
    })

    const code = await client.getBytecode({
      address: getAddress(contractAddress),
    })

    if (!code || code === '0x') {
      console.log(`  ❌ No contract deployed at ${contractAddress}`)
      console.log('     Deploy with: forge script script/DeploySimpleLeaveBook.s.sol --rpc-url http://127.0.0.1:8545 --broadcast')
      return false
    }

    console.log(`  ✅ Contract deployed at ${contractAddress}`)
    console.log(`     Bytecode size: ${code.length} bytes`)
    return true
  } catch (error) {
    console.log(`  ❌ Error checking contract: ${error instanceof Error ? error.message : 'Unknown error'}`)
    return false
  }
}

async function checkDatabase() {
  console.log('\n🗄️  Checking PostgreSQL database...')
  try {
    const { db } = await import('../src/db/db')
    const { employees } = await import('../src/db/schema')

    // Try a simple query
    const result = await db.select().from(employees).limit(1)
    console.log('  ✅ Database accessible')
    return true
  } catch (error) {
    console.log('  ❌ Database not accessible')
    console.log('     Start with: docker-compose up -d')
    console.log(`     Error: ${error instanceof Error ? error.message : 'Unknown error'}`)
    return false
  }
}

async function checkBackendAPI() {
  console.log('\n🚀 Checking Backend API...')
  try {
    const apiBase = process.env.API_BASE_URL || 'http://localhost:8787'
    const response = await fetch(`${apiBase}/health`, {
      signal: AbortSignal.timeout(3000),
    })

    if (response.ok) {
      console.log(`  ✅ Backend API running at ${apiBase}`)
      return true
    } else {
      console.log(`  ❌ Backend returned ${response.status}`)
      console.log('     Start with: bun run dev')
      return false
    }
  } catch (error) {
    console.log('  ❌ Backend API not accessible')
    console.log('     Start with: bun run dev')
    return false
  }
}

async function checkTestData() {
  console.log('\n👥 Checking test data...')
  try {
    const { db } = await import('../src/db/db')
    const { employees, wallets } = await import('../src/db/schema')
    const { eq } = await import('drizzle-orm')

    const testEmployee = await db.query.employees.findFirst({
      where: eq(employees.email, 'alice.employee@test.com'),
      with: {
        // Note: you may need to add relations to schema if not present
      },
    })

    if (!testEmployee) {
      console.log('  ❌ No test data found')
      console.log('     Run: bun run script/seed-test-data.ts')
      return false
    }

    const testWallet = await db.query.wallets.findFirst({
      where: eq(wallets.employeeId, testEmployee.id),
    })

    if (!testWallet) {
      console.log('  ⚠️  Test employee found but no wallet linked')
      console.log('     Run: bun run script/seed-test-data.ts')
      return false
    }

    console.log(`  ✅ Test data exists`)
    console.log(`     Test employee: ${testEmployee.fullName}`)
    console.log(`     Wallet: ${testWallet.address}`)
    return true
  } catch (error) {
    console.log(`  ❌ Error checking test data: ${error instanceof Error ? error.message : 'Unknown error'}`)
    return false
  }
}

async function main() {
  console.log('🔍 Verifying Services for End-to-End Testing\n')
  console.log('='.repeat(60))

  const checks = [
    { name: 'Anvil', fn: checkAnvil },
    { name: 'SimpleLeaveBook Contract', fn: checkContract },
    { name: 'PostgreSQL Database', fn: checkDatabase },
    { name: 'Backend API', fn: checkBackendAPI },
    { name: 'Test Data', fn: checkTestData },
  ]

  const results: Array<{ name: string; passed: boolean }> = []

  for (const check of checks) {
    const passed = await check.fn()
    results.push({ name: check.name, passed })
  }

  console.log('\n' + '='.repeat(60))
  console.log('📊 SUMMARY')
  console.log('='.repeat(60))

  const allPassed = results.every(r => r.passed)

  for (const result of results) {
    console.log(`${result.passed ? '✅' : '❌'} ${result.name}`)
  }

  if (allPassed) {
    console.log('\n🎉 All services are ready!')
    console.log('\n🚀 Next steps:')
    console.log('  1. Start frontend: cd ../MyBaliola/test-fe/my-baliola && npm run dev')
    console.log('  2. Open http://localhost:3000 in browser')
    console.log('  3. Connect MetaMask to Anvil Local network')
    console.log('  4. Import test private key (see seed output)')
    console.log('  5. Submit a leave request!')
    return true
  } else {
    console.log('\n⚠️  Some services are not ready. Follow the instructions above to fix.')
    return false
  }
}

main()
  .then((success) => {
    process.exit(success ? 0 : 1)
  })
  .catch((error) => {
    console.error('\n❌ Verification failed:', error)
    process.exit(1)
  })

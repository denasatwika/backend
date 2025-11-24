import { CutiTokenClient } from '../src/lib/cutitoken-client'
import { getAddress } from 'viem'

const CUTI_TOKEN_ADDRESS = process.env.CUTI_TOKEN_ADDRESS! as `0x${string}`

async function main() {
  const address = process.argv[2]
  if (!address) {
    console.log('Usage: bun run script/check-token-balance.ts <address>')
    process.exit(1)
  }

  const cutiClient = new CutiTokenClient(CUTI_TOKEN_ADDRESS)

  const balance = await cutiClient.balanceOf(getAddress(address) as `0x${string}`)
  const info = await cutiClient.getTokenInfo()

  console.log('\n🎫 Cuti Token Info:')
  console.log(`   Name: ${info.name}`)
  console.log(`   Symbol: ${info.symbol}`)
  console.log(`   Total Supply: ${info.totalSupply}`)
  console.log(`\n💰 Balance for ${address}:`)
  console.log(`   ${balance} CUTI tokens (${balance} days of leave)\n`)
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error('Error:', error)
    process.exit(1)
  })

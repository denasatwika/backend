// src/seeds/wallets.ts
import { eq } from "drizzle-orm"
import { randomUUID } from "node:crypto"

import { db } from "../../src/db/db"
import { wallets, employees } from "../../src/db/schema"
import { ensureBy, findOneBy, whereEq } from "./utils"

async function getEmployeeId(email: string) {
  const row = await findOneBy(db, employees, eq(employees.email, email))
  if (!row) {
    throw new Error(`Employee with email ${email} not found. Seed employees first.`)
  }
  return row.id
}

export async function seedWallets() {
  const items = [
    {
      employeeEmail: "alice.production@example.com",
      address: "0x1111111111111111111111111111111111111111",
      isPrimary: true,
      isVerified: true,
      nickname: "Alice Main",
      walletType: "metamask",
    },
    {
      employeeEmail: "bob.supervisor@example.com",
      address: "0x2222222222222222222222222222222222222222",
      isPrimary: true,
      isVerified: true,
      nickname: "Bob Supervisor",
      walletType: "metamask",
    },
    {
      employeeEmail: "alex.mabar@example.com",
      address: "0xa0FA8345c9F346325A23AC6525cfF18ef01EFe86",
      isPrimary: true,
      isVerified: true,
      nickname: "Alex testing",
      walletType: "metamask",
    },
    {
      employeeEmail: "dedi.lead@example.com",
      address: "0x4444444444444444444444444444444444444444",
      isPrimary: false,
      isVerified: false,
      nickname: "Dedi Backup",
      walletType: "walletconnect",
    },
    {
      employeeEmail: "greatta.agatha@example.com",
      address: "0x9c82068Fe05B7Af566cA458f9a9b78EF68C1a62E",
      isPrimary: true,
      isVerified: true,
      nickname: "Tata HR",
      walletType: "metamask",
    },
  ] as const

  for (const row of items) {
    const employeeId = await getEmployeeId(row.employeeEmail)
    const normalisedAddress = row.address.toLowerCase()

    if (row.address !== normalisedAddress) {
      await db
        .update(wallets)
        .set({ address: normalisedAddress, updatedAt: new Date() })
        .where(eq(wallets.address, row.address))
    }

    await ensureBy(db, wallets, whereEq(wallets.address, normalisedAddress), {
      id: randomUUID(),
      employeeId,
      address: normalisedAddress,
      isPrimary: row.isPrimary,
      isVerified: row.isVerified,
      nickname: row.nickname,
      walletType: row.walletType,
      lastUsedAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    })

    console.log(`💳 wallets: ensured ${normalisedAddress}`)
  }
}

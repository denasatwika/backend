// src/seeds/auth.ts
import { eq } from "drizzle-orm"
import { randomUUID } from "node:crypto"

import { db } from "../../src/db/db"
import { authNonces, userSessions, employees } from "../../src/db/schema"
import { ensureBy, findOneBy, whereEq } from "./utils"

async function getEmployeeIdByEmail(email: string) {
  const row = await findOneBy(db, employees, eq(employees.email, email))
  if (!row) {
    throw new Error(`Employee with email ${email} not found. Seed employees first.`)
  }
  return row.id
}

export async function seedAuthNonces() {
  const items = [
    {
      walletAddress: "0x1111111111111111111111111111111111111111",
      nonce: "nonce-alice",
      message: "Sign in as Alice",
      expiresAt: new Date(Date.now() + 1000 * 60 * 60),
      used: true,
    },
    {
      walletAddress: "0x2222222222222222222222222222222222222222",
      nonce: "nonce-bob",
      message: "Sign in as Bob",
      expiresAt: new Date(Date.now() + 1000 * 60 * 120),
      used: false,
    },
  ] as const

  for (const row of items) {
    await ensureBy(db, authNonces, whereEq(authNonces.nonce, row.nonce), {
      id: randomUUID(),
      walletAddress: row.walletAddress,
      nonce: row.nonce,
      message: row.message,
      expiresAt: row.expiresAt,
      used: row.used,
      createdAt: new Date(),
    })

    console.log(`🔐 auth_nonces: ensured ${row.nonce}`)
  }
}

export async function seedUserSessions() {
  const items = [
    {
      employeeEmail: "alice.production@example.com",
      walletAddress: "0x1111111111111111111111111111111111111111",
      sessionToken: "session-token-alice",
      refreshToken: "refresh-token-alice",
      expiresAt: new Date(Date.now() + 1000 * 60 * 60 * 4),
      isActive: true,
    },
    {
      employeeEmail: "bob.supervisor@example.com",
      walletAddress: "0x2222222222222222222222222222222222222222",
      sessionToken: "session-token-bob",
      refreshToken: "refresh-token-bob",
      expiresAt: new Date(Date.now() + 1000 * 60 * 60 * 4),
      isActive: true,
    },
  ] as const

  for (const row of items) {
    const employeeId = await getEmployeeIdByEmail(row.employeeEmail)

    await ensureBy(db, userSessions, whereEq(userSessions.sessionToken, row.sessionToken), {
      id: randomUUID(),
      employeeId,
      walletAddress: row.walletAddress,
      sessionToken: row.sessionToken,
      refreshToken: row.refreshToken,
      expiresAt: row.expiresAt,
      isActive: row.isActive,
      lastActivity: new Date(),
      createdAt: new Date(),
    })

    console.log(`📱 user_sessions: ensured ${row.sessionToken}`)
  }
}

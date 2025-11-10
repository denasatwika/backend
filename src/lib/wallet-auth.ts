import { eq } from 'drizzle-orm'

import { db } from '../db/db'
import { employees, wallets } from '../db/schema'
import { DomainError } from '../types/errors'

export const normaliseWalletAddress = (address: string) => address.trim().toLowerCase()

type AllowedWallet = {
  wallet: typeof wallets.$inferSelect
  employee: typeof employees.$inferSelect
}

const forbidden = () => new DomainError('Wallet not allowed', 403)

export const ensureWalletAllowed = async (address: string): Promise<AllowedWallet> => {
  const normalized = normaliseWalletAddress(address)

  const wallet = await db.query.wallets.findFirst({
    where: eq(wallets.address, normalized),
  })

  if (!wallet || !wallet.isPrimary || !wallet.isVerified) {
    throw forbidden()
  }

  const employee = await db.query.employees.findFirst({
    where: eq(employees.id, wallet.employeeId),
  })

  if (!employee || !employee.isActive) {
    throw forbidden()
  }

  return { wallet, employee }
}

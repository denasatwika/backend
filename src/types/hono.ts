import { Context } from 'hono'

export type AuthVariables = {
  employeeId: string
  walletAddress: string
  role: string
  level: string
  sessionToken: string
  session: any
}

export type AuthContext = Context<{ Variables: AuthVariables }>

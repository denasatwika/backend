import { Context, Next } from 'hono'
import { verify } from 'hono/jwt'


const authErrors = {
  missingHeader: { error: 'Authorization header missing' } as const,
  invalidToken: { error: 'Invalid token' } as const,
  sessionMissing: { error: 'Session expired or invalid' } as const,
  secretMissing: { error: 'Authentication failed' } as const,
}

export async function authMiddleware(c: Context, next: Next) {
  try {
    // Try to get token from Authorization header first
    let token = c.req.header('Authorization')?.replace('Bearer ', '')

    if (token === 'undefined') {
      token = undefined;
    }
  
    if (!token) {
      const { getCookie } = await import('hono/cookie')
      token = getCookie(c, 'access_token')
    }

    if (!token) {
      return c.json(authErrors.missingHeader, 401)
    }
    
    // If not in header, try to get from cookie
    if (!token) {
      const { getCookie } = await import('hono/cookie')
      token = getCookie(c, 'access_token')
    }

    if (!token) {
      return c.json(authErrors.missingHeader, 401)
    }
    const secret = process.env.JWT_SECRET
    if (!secret) {
      console.error('JWT_SECRET is not configured')
      return c.json(authErrors.secretMissing, 500)
    }

    let payload: Record<string, unknown>
    try {
      payload = await verify(token, secret)

      console.log("[DEBUG MIDDLEWARE] Decoded Token Payload:", JSON.stringify(payload, null, 2));

    } catch (error) {
      console.error('JWT verification failed:', error)
      return c.json(authErrors.invalidToken, 401)
    }

    const typedPayload = payload as {
      employeeId?: string
      walletAddress?: string
      role?: string
      level?: string
      exp?: number
    }

    console.log("[DEBUG MIDDLEWARE] Extracted Role:", typedPayload.role);

    if (!typedPayload.employeeId || !typedPayload.walletAddress) {
      return c.json(authErrors.invalidToken, 401)
    }

    const mockSession = {
      id: 'stateless-session',
      employeeId: typedPayload.employeeId,
      walletAddress: typedPayload.walletAddress,
      isActive: true,
      expiresAt: typedPayload.exp ? new Date(typedPayload.exp * 1000) : new Date(Date.now() + 86400000), 
      lastActivity: new Date()
    }

    c.set('employeeId', typedPayload.employeeId)
    c.set('walletAddress', typedPayload.walletAddress)
    c.set('role', typedPayload.role)
    c.set('level', typedPayload.level)
    c.set('sessionToken', token)
    c.set('session', mockSession)

    await next()
  } catch (error) {
    console.error('Auth middleware error:', error)
    return c.json(authErrors.secretMissing, 500)
  }
}

export function requireRole(...allowedRoles: string[]) {
  return async (c: Context, next: Next) => {
    const userRole = c.get('role')

    if (!allowedRoles.includes(userRole)) {
      return c.json(
        {
          error: 'Access denied',
          required: allowedRoles,
          current: userRole,
        },
        403
      )
    }

    await next()
  }
}

export function requireLevel(...allowedLevels: string[]) {
  return async (c: Context, next: Next) => {
    const userLevel = c.get('level')

    if (!allowedLevels.includes(userLevel)) {
      return c.json(
        {
          error: 'Access denied',
          required: allowedLevels,
          current: userLevel,
        },
        403
      )
    }

    await next()
  }
}

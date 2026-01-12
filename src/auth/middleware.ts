import { Context, Next } from 'hono'
import { verify } from 'hono/jwt'
import { and, eq, gt } from 'drizzle-orm'

import { db } from '../db/db'
import { userSessions } from '../db/schema'

const authErrors = {
  missingHeader: { error: 'Authorization header missing' } as const,
  invalidToken: { error: 'Invalid token' } as const,
  sessionMissing: { error: 'Session expired or invalid' } as const,
  secretMissing: { error: 'Authentication failed' } as const,
}

const IDLE_TIMEOUT_MS = 30 * 60 * 1000;

export async function authMiddleware(c: Context, next: Next) {
  try {
    // Try to get token from Authorization header first
    let token = c.req.header('Authorization')?.replace('Bearer ', '')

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
    }

    console.log("[DEBUG MIDDLEWARE] Extracted Role:", typedPayload.role);

    if (!typedPayload.employeeId || !typedPayload.walletAddress) {
      return c.json(authErrors.invalidToken, 401)
    }

    const session = await db.query.userSessions.findFirst({
      where: and(
        eq(userSessions.sessionToken, token),
        eq(userSessions.isActive, true),
        gt(userSessions.expiresAt, new Date())
      ),
    })

    if (!session) {
      return c.json(authErrors.sessionMissing, 401)
    }

    const now = new Date().getTime();
    const lastActivity = session.lastActivity ? new Date(session.lastActivity).getTime() : 0;

    if (now - lastActivity > IDLE_TIMEOUT_MS) {
      await db.update(userSessions)
        .set({ isActive: false })
        .where(eq(userSessions.id, session.id));
        
      return c.json({ error: 'Session timed out due to inactivity' }, 401);
    }

    await db
      .update(userSessions)
      .set({ lastActivity: new Date() })
      .where(eq(userSessions.id, session.id))

    c.set('employeeId', typedPayload.employeeId)
    c.set('walletAddress', typedPayload.walletAddress)
    c.set('role', typedPayload.role)
    c.set('level', typedPayload.level)
    c.set('sessionToken', token)
    c.set('session', session)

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

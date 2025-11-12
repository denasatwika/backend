import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi'
import { eq, and, desc } from 'drizzle-orm'
import { db } from '../db/db'
import { attendanceRecords, employees } from '../db/schema'
import { authMiddleware } from '../auth/middleware'
import type { AuthContext, AuthVariables } from '../types/hono'

// Schemas
const CheckInRequestSchema = z.object({
  employeeId: z.string().uuid().describe('Employee ID'),
  photo: z.string().optional().describe('Base64 encoded photo'),
})

const CheckOutRequestSchema = z.object({
  employeeId: z.string().uuid().describe('Employee ID'),
  photo: z.string().optional().describe('Base64 encoded photo'),
})

const AttendanceResponseSchema = z.object({
  id: z.string(),
  employeeId: z.string(),
  checkInAt: z.string(),
  checkInPhoto: z.string().nullable(),
  checkOutAt: z.string().nullable(),
  checkOutPhoto: z.string().nullable(),
  date: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
})

const TodayStatusResponseSchema = z.object({
  hasCheckedIn: z.boolean(),
  hasCheckedOut: z.boolean(),
  attendance: AttendanceResponseSchema.nullable(),
})

export function registerAttendanceRoutes(app: OpenAPIHono<{ Variables: AuthVariables }>) {
  // TODO: Re-enable auth middleware later
  // app.use('/attendance/*', authMiddleware)

  // Check-in endpoint
  app.openapi(
    createRoute({
      method: 'post',
      path: '/attendance/check-in',
      tags: ['Attendance'],
      request: {
        body: {
          required: true,
          content: {
            'application/json': {
              schema: CheckInRequestSchema,
            },
          },
        },
      },
      responses: {
        200: {
          description: 'Check-in successful',
          content: {
            'application/json': {
              schema: AttendanceResponseSchema,
            },
          },
        },
        409: {
          description: 'Already checked in today',
        },
      },
      security: [{ Bearer: [] }],
    }),
    async (c) => {
      const body = await c.req.json()
      const { employeeId, photo } = CheckInRequestSchema.parse(body)
      console.log('[CHECK-IN] employeeId from body:', employeeId)
      console.log('[CHECK-IN] Photo length:', photo?.length || 0)

      const today = new Date().toISOString().split('T')[0] // YYYY-MM-DD
      console.log('[CHECK-IN] Today date:', today)

      // Check if already checked in today
      const existing = await db.query.attendanceRecords.findFirst({
        where: and(
          eq(attendanceRecords.employeeId, employeeId),
          eq(attendanceRecords.date, today)
        ),
      })

      if (existing) {
        console.log('[CHECK-IN] Already checked in, existing record:', existing.id)
        return c.json({ error: 'Already checked in today' }, 409)
      }

      console.log('[CHECK-IN] Creating new record...')

      // Create check-in record
      const [record] = await db
        .insert(attendanceRecords)
        .values({
          employeeId,
          checkInAt: new Date(),
          checkInPhoto: photo || null,
          date: today,
        })
        .returning()

      console.log('[CHECK-IN] Record created successfully:', record.id)

      return c.json({
        id: record.id,
        employeeId: record.employeeId,
        checkInAt: record.checkInAt.toISOString(),
        checkInPhoto: record.checkInPhoto,
        checkOutAt: record.checkOutAt ? record.checkOutAt.toISOString() : null,
        checkOutPhoto: record.checkOutPhoto,
        date: record.date,
        createdAt: record.createdAt!.toISOString(),
        updatedAt: record.updatedAt!.toISOString(),
      })
    }
  )

  // Check-out endpoint
  app.openapi(
    createRoute({
      method: 'post',
      path: '/attendance/check-out',
      tags: ['Attendance'],
      request: {
        body: {
          required: true,
          content: {
            'application/json': {
              schema: CheckOutRequestSchema,
            },
          },
        },
      },
      responses: {
        200: {
          description: 'Check-out successful',
          content: {
            'application/json': {
              schema: AttendanceResponseSchema,
            },
          },
        },
        404: {
          description: 'No check-in found for today',
        },
        409: {
          description: 'Already checked out',
        },
      },
      security: [{ Bearer: [] }],
    }),
    async (c) => {
      const body = await c.req.json()
      const { employeeId, photo } = CheckOutRequestSchema.parse(body)

      const today = new Date().toISOString().split('T')[0]

      // Find today's check-in record
      const existing = await db.query.attendanceRecords.findFirst({
        where: and(
          eq(attendanceRecords.employeeId, employeeId),
          eq(attendanceRecords.date, today)
        ),
      })

      if (!existing) {
        return c.json({ error: 'No check-in found for today' }, 404)
      }

      if (existing.checkOutAt) {
        return c.json({ error: 'Already checked out' }, 409)
      }

      // Update with check-out
      const [record] = await db
        .update(attendanceRecords)
        .set({
          checkOutAt: new Date(),
          checkOutPhoto: photo || null,
          updatedAt: new Date(),
        })
        .where(eq(attendanceRecords.id, existing.id))
        .returning()

      return c.json({
        id: record.id,
        employeeId: record.employeeId,
        checkInAt: record.checkInAt.toISOString(),
        checkInPhoto: record.checkInPhoto,
        checkOutAt: record.checkOutAt ? record.checkOutAt.toISOString() : null,
        checkOutPhoto: record.checkOutPhoto,
        date: record.date,
        createdAt: record.createdAt!.toISOString(),
        updatedAt: record.updatedAt!.toISOString(),
      })
    }
  )

  // Get today's status
  app.openapi(
    createRoute({
      method: 'get',
      path: '/attendance/today/:employeeId',
      tags: ['Attendance'],
      request: {
        params: z.object({
          employeeId: z.string().uuid(),
        }),
      },
      responses: {
        200: {
          description: 'Today attendance status',
          content: {
            'application/json': {
              schema: TodayStatusResponseSchema,
            },
          },
        },
      },
      security: [{ Bearer: [] }],
    }),
    async (c) => {
      const { employeeId } = c.req.param()
      const today = new Date().toISOString().split('T')[0]

      const record = await db.query.attendanceRecords.findFirst({
        where: and(
          eq(attendanceRecords.employeeId, employeeId),
          eq(attendanceRecords.date, today)
        ),
      })

      if (!record) {
        return c.json({
          hasCheckedIn: false,
          hasCheckedOut: false,
          attendance: null,
        })
      }

      return c.json({
        hasCheckedIn: true,
        hasCheckedOut: !!record.checkOutAt,
        attendance: {
          id: record.id,
          employeeId: record.employeeId,
          checkInAt: record.checkInAt.toISOString(),
          checkInPhoto: record.checkInPhoto,
          checkOutAt: record.checkOutAt ? record.checkOutAt.toISOString() : null,
          checkOutPhoto: record.checkOutPhoto,
          date: record.date,
          createdAt: record.createdAt!.toISOString(),
          updatedAt: record.updatedAt!.toISOString(),
        },
      })
    }
  )

  // Get attendance history
  app.openapi(
    createRoute({
      method: 'get',
      path: '/attendance/:employeeId',
      tags: ['Attendance'],
      request: {
        params: z.object({
          employeeId: z.string().uuid(),
        }),
      },
      responses: {
        200: {
          description: 'Attendance records',
          content: {
            'application/json': {
              schema: z.array(AttendanceResponseSchema),
            },
          },
        },
      },
      security: [{ Bearer: [] }],
    }),
    async (c) => {
      const { employeeId } = c.req.param()

      const records = await db.query.attendanceRecords.findMany({
        where: eq(attendanceRecords.employeeId, employeeId),
        orderBy: [desc(attendanceRecords.date)],
        limit: 30, // Last 30 days
      })

      return c.json(
        records.map((record) => ({
          id: record.id,
          employeeId: record.employeeId,
          checkInAt: record.checkInAt.toISOString(),
          checkInPhoto: record.checkInPhoto,
          checkOutAt: record.checkOutAt ? record.checkOutAt.toISOString() : null,
          checkOutPhoto: record.checkOutPhoto,
          date: record.date,
          createdAt: record.createdAt!.toISOString(),
          updatedAt: record.updatedAt!.toISOString(),
        }))
      )
    }
  )
}

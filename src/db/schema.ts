// lib/db/schema.ts - Complete schema with requests
import {pgTable, uuid, varchar, boolean, timestamp, text, integer, date} from 'drizzle-orm/pg-core';

export const employmentType = ['FULL_TIME', 'PROBATION', 'INTERN'] as const;
export const employeeLevel = ['EMPLOYEE', 'SUPERVISOR', 'CHIEF', 'HR'] as const;
export const requestType = ['OVERTIME', 'LEAVE'] as const;
export const requestStatus = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'] as const;
export const leaveType = ['ANNUAL', 'SICK', 'UNPAID', 'EMERGENCY', 'MATERNITY', 'PATERNITY'] as const;

// ================================
// 🏢 MASTER DATA TABLES
// ================================

export const departments = pgTable('departments', {
    id: uuid('id').primaryKey().defaultRandom(),
    name: varchar('name', { length: 100 }).notNull(),
    code: varchar('code', { length: 10 }).notNull().unique(),
    description: text('description'),
});

// ================================
// 👥 EMPLOYEES
// ================================

export const employees = pgTable('employees', {
    id: uuid('id').primaryKey().defaultRandom(),
    fullName: varchar('full_name', { length: 100 }).notNull(),
    email: varchar('email', { length: 255 }).notNull().unique(),
    phone: varchar('phone', { length: 20 }).notNull(),
    employmentType: text('employment_type', { enum: employmentType }).notNull(),
    level: text('level', { enum: employeeLevel }).notNull(),
    departmentId: uuid('department_id').references(() => departments.id).notNull(),
    isActive: boolean('is_active').default(true),
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
});

export const wallets = pgTable('wallets', {
    id: uuid('id').primaryKey().defaultRandom(),
    employeeId: uuid('employee_id').references(() => employees.id).notNull(),
    address: varchar('address', { length: 42 }).notNull().unique(),
    isPrimary: boolean('is_primary').default(false),
    isVerified: boolean('is_verified').default(false),
    nickname: varchar('nickname', { length: 100 }),
    walletType: varchar('wallet_type', { length: 50 }),
    lastUsedAt: timestamp('last_used_at'),
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
});

// ================================
// 🔐 AUTHENTICATION SYSTEM
// ================================

export const authNonces = pgTable('auth_nonces', {
    id: uuid('id').primaryKey().defaultRandom(),
    walletAddress: varchar('wallet_address', { length: 42 }).notNull(),
    nonce: varchar('nonce', { length: 100 }).notNull().unique(),
    message: text('message').notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    used: boolean('used').default(false),
    createdAt: timestamp('created_at').defaultNow(),
});

export const userSessions = pgTable('user_sessions', {
    id: uuid('id').primaryKey().defaultRandom(),
    employeeId: uuid('employee_id').references(() => employees.id).notNull(),
    walletAddress: varchar('wallet_address', { length: 42 }).notNull(),
    sessionToken: varchar('session_token', { length: 500 }).notNull().unique(),
    refreshToken: varchar('refresh_token', { length: 500 }).unique(),
    expiresAt: timestamp('expires_at').notNull(),
    lastActivity: timestamp('last_activity').defaultNow(),
    ipAddress: varchar('ip_address', { length: 45 }),
    userAgent: text('user_agent'),
    isActive: boolean('is_active').default(true),
    createdAt: timestamp('created_at').defaultNow(),
});

// ================================
// 📝 REQUESTS SYSTEM
// ================================

export const requests = pgTable('requests', {
    id: uuid('id').primaryKey().defaultRandom(),
    requesterId: uuid('requester_id').references(() => employees.id).notNull(),
    type: text('type', { enum: requestType }).notNull(),
    status: text('status', { enum: requestStatus }).notNull().default('PENDING'),
    
    // For OVERTIME requests
    overtimeDate: date('overtime_date'),
    overtimeStartTime: varchar('overtime_start_time', { length: 5 }), // HH:MM format
    overtimeEndTime: varchar('overtime_end_time', { length: 5 }),
    overtimeHours: integer('overtime_hours'),
    overtimeReason: text('overtime_reason'),
    
    // For LEAVE requests
    leaveType: text('leave_type', { enum: leaveType }),
    leaveStartDate: date('leave_start_date'),
    leaveEndDate: date('leave_end_date'),
    leaveDays: integer('leave_days'),
    leaveReason: text('leave_reason'),
    
    // Common fields
    notes: text('notes'),
    attachmentUrl: varchar('attachment_url', { length: 500 }),
    
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
});

export const approvals = pgTable('approvals', {
    id: uuid('id').primaryKey().defaultRandom(),
    requestId: uuid('request_id').references(() => requests.id).notNull(),
    approverId: uuid('approver_id').references(() => employees.id).notNull(),
    approverLevel: text('approver_level', { enum: employeeLevel }).notNull(),
    stage: integer('stage').notNull(), // 1, 2, 3
    status: text('status', { enum: requestStatus }).notNull().default('PENDING'),
    comments: text('comments'),
    decidedAt: timestamp('decided_at'),
    createdAt: timestamp('created_at').defaultNow(),
});
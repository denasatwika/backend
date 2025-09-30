// lib/db/schema.ts - Simplified schema for login only
import {pgTable, uuid, varchar, boolean, timestamp, integer, text, jsonb, AnyPgColumn} from 'drizzle-orm/pg-core';

// ================================
// 🏢 MASTER DATA TABLES
// ================================

export const departments = pgTable('departments', {
    id: uuid('id').primaryKey().defaultRandom(),
    name: varchar('name', { length: 100 }).notNull(),
    code: varchar('code', { length: 10 }).notNull(),
    description: text('description'),
});

export const roles = pgTable('roles', {
    id: uuid('id').primaryKey().defaultRandom(),
    name: varchar('name', { length: 50 }).notNull().unique(), // requester, approver
    code: varchar('code', { length: 10 }).notNull().unique(), // REQ, APP
    permissions: jsonb('permissions'), // array of permission strings
    createdAt: timestamp('created_at').defaultNow(),
});

export const employmentTypes = pgTable('employment_types', {
    id: uuid('id').primaryKey().defaultRandom(),
    name: varchar('name', { length: 50 }).notNull().unique(),
    code: varchar('code', { length: 10 }).notNull().unique(),
    description: text('description'),
});

export const employeeLevels = pgTable('employee_levels', {
    id: uuid('id').primaryKey().defaultRandom(),
    name: varchar('name', { length: 50 }).notNull().unique(), // Employee, Supervisor, Chief, HR
    code: varchar('code', { length: 10 }).notNull().unique(), // EMP, SUP, CHF, HR
    hierarchyLevel: integer('hierarchy_level').notNull(), // 1, 2, 3, 4
    description: text('description'),
    canApproveLevels: jsonb('can_approve_levels'), // array of level codes this level can approve
    createdAt: timestamp('created_at').defaultNow(),
});

export const positions = pgTable('positions', {
    id: uuid('id').primaryKey().defaultRandom(),
    name: varchar('name', { length: 100 }).notNull().unique(),
    departmentId: uuid('department_id').references(() => departments.id).notNull(),
    employeeLevelId: uuid('employee_level_id').references(() => employeeLevels.id).notNull(),
    description: text('description'),
    isActive: boolean('is_active').default(true),
});

// ================================
// 👥 USERS
// ================================

export const users = pgTable('users', {
    id: uuid('id').primaryKey(),
    fullName: varchar('full_name', { length: 100 }).notNull(),
    email: varchar('email', { length: 255 }).notNull().unique(),
    phone: varchar('phone', { length: 20 }).notNull(),
    employmentTypeId: uuid('employment_type_id').references(() => employmentTypes.id).notNull(),
    departmentId: uuid('department_id').references(() => departments.id).notNull(),
    positionId: uuid('position_id').references(() => positions.id).notNull(),
    roleId: uuid('role_id').references(() => roles.id).notNull(),
    employeeLevelId: uuid('employee_level_id').references(() => employeeLevels.id).notNull(),
    hireDate: timestamp('hire_date').notNull().defaultNow().notNull(),
    isActive: boolean('is_active').default(true),
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
});

export const wallets = pgTable('wallets', {
    id: uuid('id').primaryKey().defaultRandom(),
    employeeId: uuid('employee_id').references(() => users.id).notNull(),
    address: varchar('address', { length: 42 }).notNull().unique(), // 0x... format
    isPrimary: boolean('is_primary').default(false),
    isVerified: boolean('is_verified').default(false),
    nickname: varchar('nickname', { length: 100 }),
    walletType: varchar('wallet_type', { length: 50 }), // metamask, mandala, etc.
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
    message: text('message').notNull(), // complete message that was signed
    expiresAt: timestamp('expires_at').notNull(),
    used: boolean('used').default(false),
    createdAt: timestamp('created_at').defaultNow(),
});

export const userSessions = pgTable('user_sessions', {
    id: uuid('id').primaryKey().defaultRandom(),
    employeeId: uuid('employee_id').references(() => users.id).notNull(),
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
// 🔄 TYPESCRIPT TYPES
// ================================

export type Department = typeof departments.$inferSelect;
export type NewDepartment = typeof departments.$inferInsert;

export type Role = typeof roles.$inferSelect;
export type NewRole = typeof roles.$inferInsert;

export type EmploymentType = typeof employmentTypes.$inferSelect;
export type NewEmploymentType = typeof employmentTypes.$inferInsert;

export type EmployeeLevel = typeof employeeLevels.$inferSelect;
export type NewEmployeeLevel = typeof employeeLevels.$inferInsert;

export type Position = typeof positions.$inferSelect;
export type NewPosition = typeof positions.$inferInsert;

export type Employee = typeof users.$inferSelect;
export type NewEmployee = typeof users.$inferInsert;

export type Wallet = typeof wallets.$inferSelect;
export type NewWallet = typeof wallets.$inferInsert;

export type AuthNonce = typeof authNonces.$inferSelect;
export type NewAuthNonce = typeof authNonces.$inferInsert;

export type UserSession = typeof userSessions.$inferSelect;
export type NewUserSession = typeof userSessions.$inferInsert;
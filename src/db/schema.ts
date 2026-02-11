// lib/db/schema.ts
import {
    pgTable, uuid, varchar, boolean, timestamp, text, integer, date, time, bigint,
    index, uniqueIndex, unique, check, pgEnum, jsonb
} from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { id } from 'zod/v4/locales'

/* ================================
   ENUMS (real Postgres enums)
================================ */
export const employmentTypeEnum = pgEnum('employment_type', [
    'FULL_TIME', 'PROBATION', 'INTERN',
])

export const employeeLevelEnum = pgEnum('employee_level', [
    'EMPLOYEE', 'SUPERVISOR', 'CHIEF', 'HR',
])

export const employeeRoleEnum = pgEnum('employee_role', [
    'USER', 'APPROVER', 'ADMIN'
])

export const requestTypeEnum = pgEnum('request_type', [
    'OVERTIME', 'LEAVE',
])

export const requestStatusEnum = pgEnum('request_status', [
    'PENDING', 'APPROVED', 'REJECTED', 'CANCELLED',
])

export const leaveTypeEnum = pgEnum('leave_type', [
    'Sakit', 'Izin', 'Cuti',
])

export const leaveChainRequestStatusEnum = pgEnum('leave_chain_request_status', [
    'PENDING_SIGNATURE',
    'QUEUED',
    'SENDING',
    'WAITING_CONFIRMATION',
    'CONFIRMED',
    'FAILED',
    'EXPIRED',
])
export type LeaveChainRequestStatus = (typeof leaveChainRequestStatusEnum.enumValues)[number]

export const attendanceEventTypeEnum = pgEnum('attendance_event_type', [
    'CHECK_IN', 'CHECK_OUT'
])

export const attendanceStatusEnum = pgEnum('attendance_status', [
    'PRESENT', 'ABSENT', 'LATE', 'ON_LEAVE'
])

export const signatureStatusEnum = pgEnum('signature_status', [
    'pending', 'signed', 'rejected'
]);

/* ================================
   🏢 MASTER DATA
================================ */
export const departments = pgTable('departments', {
    id: uuid('id').primaryKey().defaultRandom(),
    name: varchar('name', { length: 100 }).notNull(),
    code: varchar('code', { length: 10 }).notNull().unique(),
    description: text('description'),
})

/* ================================
   👥 EMPLOYEES
================================ */
export const employees = pgTable('employees', {
    id: uuid('id').primaryKey().defaultRandom(),
    fullName: varchar('full_name', { length: 100 }).notNull(),
    email: varchar('email', { length: 255 }).notNull().unique(),
    phone: varchar('phone', { length: 20 }).notNull(),
    employmentType: employmentTypeEnum('employment_type').notNull(),
    level: employeeLevelEnum('level').notNull(),
    role: employeeRoleEnum('role').notNull(),
    departmentId: uuid('department_id')
        .references(() => departments.id, { onDelete: 'restrict' })
        .notNull(),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
})

/* ================================
   👛 WALLETS
   — store addresses LOWERCASE in app code
================================ */
export const wallets = pgTable('wallets', {
    id: uuid('id').primaryKey().defaultRandom(),
    employeeId: uuid('employee_id')
        .references(() => employees.id, { onDelete: 'cascade' })
        .notNull(),
    address: varchar('address', { length: 42 }).notNull(), // 0x + 40 hex
    isPrimary: boolean('is_primary').notNull().default(false),
    isVerified: boolean('is_verified').notNull().default(false),
    nickname: varchar('nickname', { length: 100 }),
    walletType: varchar('wallet_type', { length: 50 }),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
}, (t) => [
    // case-insensitive uniqueness
    uniqueIndex('ux_wallets_address_lower').on(sql`lower(${t.address})`),

    // at most one primary wallet per employee
    uniqueIndex('ux_wallets_primary_per_employee')
        .on(t.employeeId)
        .where(sql`${t.isPrimary} = true`),

    index('ix_wallets_employee').on(t.employeeId),
])

/* ================================
   🔐 AUTH (nonce + optional sessions)
================================ */
export const authNonces = pgTable('auth_nonces', {
    id: uuid('id').primaryKey().defaultRandom(),
    walletAddress: varchar('wallet_address', { length: 42 }).notNull(), // store LOWERCASE
    nonce: varchar('nonce', { length: 160 }).notNull().unique(),
    message: text('message').notNull(), // exact message to sign
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
}, (t) => [
    index('ix_auth_nonces_addr').on(t.walletAddress),
    index('ix_auth_nonces_expiry').on(t.expiresAt),
])

// Keep this table if you want refresh tokens / forced logout control.
// If you go stateless JWT-only, you can drop it.
export const userSessions = pgTable('user_sessions', {
    id: uuid('id').primaryKey().defaultRandom(),
    employeeId: uuid('employee_id')
        .references(() => employees.id, { onDelete: 'cascade' })
        .notNull(),
    walletAddress: varchar('wallet_address', { length: 42 }).notNull(),
    sessionToken: varchar('session_token', { length: 500 }).notNull().unique(),
    refreshToken: varchar('refresh_token', { length: 500 }).unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    lastActivity: timestamp('last_activity', { withTimezone: true }).defaultNow(),
    ipAddress: varchar('ip_address', { length: 45 }),
    userAgent: text('user_agent'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
}, (t) => [
    index('ix_sessions_employee_active')
        .on(t.employeeId)
        .where(sql`${t.isActive} = true`),
])

/* ================================
   📝 REQUESTS
   — use Postgres date/time types for sane checks
================================ */
export const overtimeRequests = pgTable('overtime_requests', {
    id: uuid('id').primaryKey().defaultRandom(),
    requesterId: uuid('requester_id')
        .references(() => employees.id, { onDelete: 'restrict' })
        .notNull(),
    status: requestStatusEnum('status').notNull().default('PENDING'),
    overtimeDate: date('overtime_date').notNull(),
    overtimeStartTime: time('overtime_start_time').notNull(), // HH:MM:ss
    overtimeEndTime: time('overtime_end_time').notNull(),
    overtimeHours: integer('overtime_hours').notNull(),
    overtimeReason: text('overtime_reason').notNull(),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
    // Blockchain tracking
    blockchainTxHash: varchar('blockchain_tx_hash', { length: 66 }),
    blockchainStatus: varchar('blockchain_status', { length: 50 }),
}, (t) => [
    check('chk_overtime_time',
        sql`${t.overtimeEndTime} > ${t.overtimeStartTime}`
    ),
    index('ix_overtime_requests_requester').on(t.requesterId),
    index('ix_overtime_requests_status').on(t.status),
    index('ix_overtime_requests_date').on(t.overtimeDate),
])

export const leaveRequests = pgTable('leave_requests', {
    id: uuid('id').primaryKey().defaultRandom(),
    requesterId: uuid('requester_id')
        .references(() => employees.id, { onDelete: 'restrict' })
        .notNull(),
    status: requestStatusEnum('status').notNull().default('PENDING'),
    leaveType: leaveTypeEnum('leave_type').notNull(),
    leaveStartDate: date('leave_start_date').notNull(),
    leaveEndDate: date('leave_end_date').notNull(),
    leaveDays: integer('leave_days').notNull(),
    leaveReason: text('leave_reason').notNull(),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
    // Blockchain tracking
    blockchainTxHash: varchar('blockchain_tx_hash', { length: 66 }),
    blockchainStatus: varchar('blockchain_status', { length: 50 }),
}, (t) => [
    check('chk_leave_dates',
        sql`${t.leaveEndDate} >= ${t.leaveStartDate}`
    ),
    index('ix_leave_requests_requester').on(t.requesterId),
    index('ix_leave_requests_status').on(t.status),
    index('ix_leave_requests_type').on(t.leaveType),
])

export const leaveChainRequests = pgTable('leave_chain_requests', {
    id: uuid('id').primaryKey().defaultRandom(),
    leaveRequestId: uuid('leave_request_id')
        .references(() => leaveRequests.id, { onDelete: 'set null' }),
    requesterAddress: varchar('requester_address', { length: 42 }).notNull(),
    requestId: varchar('request_id', { length: 66 }).notNull(),
    leaveType: text('leave_type').notNull(),
    startDate: bigint('start_date', { mode: 'number' }).notNull(),
    endDate: bigint('end_date', { mode: 'number' }).notNull(),
    leaveDays: integer('leave_days').notNull(),
    reason: text('reason').notNull(),
    docHash: varchar('doc_hash', { length: 66 }).notNull(),
    nonce: varchar('nonce', { length: 66 }).notNull(),
    deadline: bigint('deadline', { mode: 'number' }).notNull(),
    status: leaveChainRequestStatusEnum('status').notNull().default('PENDING_SIGNATURE'),
    signature: text('signature'),
    txHash: varchar('tx_hash', { length: 66 }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    signedAt: timestamp('signed_at', { withTimezone: true }),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    nextRunAt: timestamp('next_run_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
}, (t) => [
    uniqueIndex('ux_leave_chain_requests_request_id').on(t.requestId),
    index('ix_leave_chain_requests_status').on(t.status),
    index('ix_leave_chain_requests_next_run').on(t.nextRunAt),
])

/* ================================
   ✅ APPROVALS
================================ */

export const approvals = pgTable('approvals', {
    id: uuid('id').primaryKey().defaultRandom(),
    requestType: requestTypeEnum('request_type').notNull(),
    requestId: uuid('request_id').notNull(),
    approverId: uuid('approver_id')
        .references(() => employees.id, { onDelete: 'restrict' })
        .notNull(),
    approverLevel: employeeLevelEnum('approver_level').notNull(),
    stage: integer('stage').notNull(), // 1, 2, 3
    status: requestStatusEnum('status').notNull().default('PENDING'),
    comments: text('comments'),
    commentsHash: varchar('comments_hash', { length: 66 }),
    signature: text('signature'),
    signatureR: varchar('signature_r', { length: 66 }),
    signatureS: varchar('signature_s', { length: 66 }),
    signatureV: integer('signature_v'),
    signedAt: timestamp('signed_at', { withTimezone: true }),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
    // Blockchain tracking
    blockchainTxHash: varchar('blockchain_tx_hash', { length: 66 }),
    blockchainConfirmedAt: timestamp('blockchain_confirmed_at', { withTimezone: true }),
    blockchainSynced: boolean('blockchain_synced').default(false),
}, (t) => [
    index('ix_approvals_request').on(t.requestType, t.requestId),
    // exactly one row per stage per request
    uniqueIndex('ux_approvals_request_stage').on(t.requestType, t.requestId, t.stage),
    // optional: block same approver twice in same stage for same request
    uniqueIndex('ux_approvals_request_approver_stage').on(t.requestType, t.requestId, t.approverId, t.stage),
])

export const departmentApprovers = pgTable('department_approvers', {
    id: uuid('id').primaryKey().defaultRandom(),
    departmentId: uuid('department_id')
        .references(() => departments.id, { onDelete: 'cascade' })
        .notNull(),
    employeeId: uuid('employee_id')
        .references(() => employees.id, { onDelete: 'restrict' })
        .notNull(),
    approverStage: integer('approver_stage').notNull(), // 1, 2, 3
}, (t) => [
    index('ix_dept_approvers_department').on(t.departmentId),
    uniqueIndex('ux_dept_approvers_dept_employee').on(t.departmentId, t.employeeId),
    index('ix_approver_stage').on(t.approverStage),
])

/* ================================
   📎 REQUEST ATTACHMENTS
================================ */
export const requestAttachments = pgTable('request_attachments', {
    id: uuid('id').primaryKey().defaultRandom(),
    requestType: requestTypeEnum('request_type'),
    requestId: uuid('request_id'),
    uploaderId: uuid('uploader_id')
        .references(() => employees.id, { onDelete: 'restrict' })
        .notNull(),
    cid: varchar('cid', { length: 100 }).notNull(),
    url: varchar('url', { length: 500 }).notNull(),
    name: varchar('name', { length: 255 }).notNull(),
    mimeType: varchar('mime_type', { length: 120 }).notNull(),
    size: integer('size').notNull(),
    linkedAt: timestamp('linked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
}, (t) => [
    index('ix_request_attachments_request').on(t.requestType, t.requestId),
    index('ix_request_attachments_uploader').on(t.uploaderId),
])

/* ================================
   🕐 ATTENDANCE
================================ */
export const attendanceRecords = pgTable('attendance_records', {
    id: uuid('id').primaryKey().defaultRandom(),
    employeeId: uuid('employee_id')
        .references(() => employees.id, { onDelete: 'cascade' })
        .notNull(),
    checkInAt: timestamp('check_in_at', { withTimezone: true }).notNull(),
    checkInPhoto: text('check_in_photo'),
    checkOutAt: timestamp('check_out_at', { withTimezone: true }),
    checkOutPhoto: text('check_out_photo'),
    date: varchar('date', { length: 10 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
}, (t) => [
    index('ix_attendance_employee_date').on(t.employeeId, t.date),
    index('ix_attendance_date').on(t.date),
    unique('uq_attendance_employee_date').on(t.employeeId, t.date),
])

/* ================================
   🔐 MULTISIG APPROVAL SYSTEM
================================ */

export const multisigRoleEnum = pgEnum('multisig_role', [
    'NONE', 'SUPERVISOR', 'CHIEF', 'HR',
])
export type MultisigRole = (typeof multisigRoleEnum.enumValues)[number]

export const approverRoles = pgTable('approver_roles', {
    id: uuid('id').primaryKey().defaultRandom(),
    walletAddress: varchar('wallet_address', { length: 42 }).notNull(),
    employeeId: uuid('employee_id')
        .references(() => employees.id, { onDelete: 'set null' }),
    role: multisigRoleEnum('role').notNull().default('NONE'),
    assignedBy: uuid('assigned_by')
        .references(() => employees.id, { onDelete: 'set null' }),
    assignedAt: timestamp('assigned_at', { withTimezone: true }).defaultNow(),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
}, (t) => [
    uniqueIndex('ux_approver_roles_wallet_lower').on(sql`lower(${t.walletAddress})`),
    index('ix_approver_roles_employee').on(t.employeeId),
    index('ix_approver_roles_role').on(t.role),
])

export const multisigApprovals = pgTable('multisig_approvals', {
    id: uuid('id').primaryKey().defaultRandom(),
    requestId: varchar('request_id', { length: 66 }).notNull(),
    leaveRequestId: uuid('leave_request_id')
        .references(() => leaveRequests.id, { onDelete: 'set null' }),
    approverAddress: varchar('approver_address', { length: 42 }).notNull(),
    approverRole: multisigRoleEnum('approver_role').notNull(),
    signature: text('signature'),
    txHash: varchar('tx_hash', { length: 66 }),
    approvedAt: timestamp('approved_at', { withTimezone: true }).defaultNow(),
    onChainConfirmed: boolean('on_chain_confirmed').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
}, (t) => [
    index('ix_multisig_approvals_request').on(t.requestId),
    index('ix_multisig_approvals_leave_request').on(t.leaveRequestId),
    uniqueIndex('ux_multisig_approvals_request_approver').on(
        t.requestId,
        sql`lower(${t.approverAddress})`
    ),
])

export const multisigRequestState = pgTable('multisig_request_state', {
    id: uuid('id').primaryKey().defaultRandom(),
    requestId: varchar('request_id', { length: 66 }).notNull(),
    leaveRequestId: uuid('leave_request_id')
        .references(() => leaveRequests.id, { onDelete: 'set null' }),
    approvalCount: integer('approval_count').notNull().default(0),
    threshold: integer('threshold').notNull().default(3),
    partialNotified: boolean('partial_notified').notNull().default(false),
    thresholdReached: boolean('threshold_reached').notNull().default(false),
    executed: boolean('executed').notNull().default(false),
    executeTxHash: varchar('execute_tx_hash', { length: 66 }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
}, (t) => [
    uniqueIndex('ux_multisig_request_state_request_id').on(t.requestId),
    index('ix_multisig_request_state_leave_request').on(t.leaveRequestId),
])

export const documents = pgTable('documents', {
  id: uuid('id').primaryKey().defaultRandom(),
  batchId: varchar('batch_id', { length: 256 }).notNull(),
  title: varchar('title', { length: 256 }).notNull(),
  filename: varchar('filename', { length: 256 }).notNull(),
  filePath: varchar('file_path', { length: 256 }).notNull(),
  mimeType: varchar('mime_type', { length: 100 }),
  sizeBytes: integer('size_bytes'),
  status: varchar('status', { length: 50 }).default('draft').notNull(),
  uploadedByUserId: uuid('uploaded_by_user_id').references(() => employees.id), 
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
}, (table) => {
  return {
    uploadedByIdx: index('documents_uploaded_by_idx').on(table.uploadedByUserId),
    batchIdx: index('documents_batch_idx').on(table.batchId),
    createdAtIdx: index('documents_created_at_idx').on(table.createdAt),
    statusIdx: index('documents_status_idx').on(table.status),
  };
});

export const userSignatures = pgTable('user_signatures', {
    id: uuid('id').defaultRandom().primaryKey(),
    documentId: uuid('document_id').references(() => documents.id).notNull(),
    userId: uuid('user_id').references(() => employees.id).notNull(),
    signatureId: uuid('signature_id').references(() => signatures.id),
    status: signatureStatusEnum('status').default('pending').notNull(),
    position: jsonb('position').notNull(), 
    signedAt: timestamp('signed_at'),
    rejectedReason: text('rejected_reason'), 
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
    uniqueIndex('ux_user_signatures_document_user').on(t.documentId, t.userId),
]);

export const signatures = pgTable('signatures', {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id').references(() => employees.id).notNull(),
    signatureImagePath: varchar('signature_image_path', { length: 256 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const notifications = pgTable('notifications', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('employee_id').references(() => employees.id).notNull(),
  status: text('status').notNull(),
  title: text('title').notNull(),
  documentId: uuid('document_id').references(() => documents.id),
  isRead: boolean('is_read').default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});
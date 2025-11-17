-- Migration: Add tables for CompanyMultisig approval system

-- Create enum for multisig roles
DO $$ BEGIN
  CREATE TYPE "public"."multisig_role" AS ENUM('NONE', 'SUPERVISOR', 'CHIEF', 'HR');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- Create approver_roles table to map wallet addresses to their roles
CREATE TABLE IF NOT EXISTS "approver_roles" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "wallet_address" varchar(42) NOT NULL,
  "employee_id" uuid REFERENCES "employees"("id") ON DELETE SET NULL,
  "role" "multisig_role" NOT NULL DEFAULT 'NONE',
  "assigned_by" uuid REFERENCES "employees"("id") ON DELETE SET NULL,
  "assigned_at" timestamp with time zone DEFAULT now(),
  "is_active" boolean NOT NULL DEFAULT true,
  "created_at" timestamp with time zone DEFAULT now(),
  "updated_at" timestamp with time zone DEFAULT now()
);

-- Create unique index on wallet_address (case-insensitive)
CREATE UNIQUE INDEX IF NOT EXISTS "ux_approver_roles_wallet_lower" ON "approver_roles" (lower("wallet_address"));

-- Create index on employee_id
CREATE INDEX IF NOT EXISTS "ix_approver_roles_employee" ON "approver_roles" ("employee_id");

-- Create index on role for fast lookups
CREATE INDEX IF NOT EXISTS "ix_approver_roles_role" ON "approver_roles" ("role");

-- Create multisig_approvals table to track individual approvals
CREATE TABLE IF NOT EXISTS "multisig_approvals" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "request_id" varchar(66) NOT NULL,
  "leave_request_id" uuid REFERENCES "leave_requests"("id") ON DELETE SET NULL,
  "approver_address" varchar(42) NOT NULL,
  "approver_role" "multisig_role" NOT NULL,
  "signature" text,
  "tx_hash" varchar(66),
  "approved_at" timestamp with time zone DEFAULT now(),
  "on_chain_confirmed" boolean NOT NULL DEFAULT false,
  "created_at" timestamp with time zone DEFAULT now(),
  "updated_at" timestamp with time zone DEFAULT now()
);

-- Create index on request_id for fast lookups
CREATE INDEX IF NOT EXISTS "ix_multisig_approvals_request" ON "multisig_approvals" ("request_id");

-- Create index on leave_request_id
CREATE INDEX IF NOT EXISTS "ix_multisig_approvals_leave_request" ON "multisig_approvals" ("leave_request_id");

-- Ensure one approval per approver per request
CREATE UNIQUE INDEX IF NOT EXISTS "ux_multisig_approvals_request_approver" ON "multisig_approvals" ("request_id", lower("approver_address"));

-- Create multisig_request_state table to track overall request state
CREATE TABLE IF NOT EXISTS "multisig_request_state" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "request_id" varchar(66) NOT NULL UNIQUE,
  "leave_request_id" uuid REFERENCES "leave_requests"("id") ON DELETE SET NULL,
  "approval_count" integer NOT NULL DEFAULT 0,
  "threshold" integer NOT NULL DEFAULT 3,
  "partial_notified" boolean NOT NULL DEFAULT false,
  "threshold_reached" boolean NOT NULL DEFAULT false,
  "executed" boolean NOT NULL DEFAULT false,
  "execute_tx_hash" varchar(66),
  "created_at" timestamp with time zone DEFAULT now(),
  "updated_at" timestamp with time zone DEFAULT now()
);

-- Create index on request_id
CREATE INDEX IF NOT EXISTS "ix_multisig_request_state_request" ON "multisig_request_state" ("request_id");

-- Create index on leave_request_id
CREATE INDEX IF NOT EXISTS "ix_multisig_request_state_leave_request" ON "multisig_request_state" ("leave_request_id");

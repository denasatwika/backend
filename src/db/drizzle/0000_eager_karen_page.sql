CREATE TYPE "public"."attendance_event_type" AS ENUM('CHECK_IN', 'CHECK_OUT');--> statement-breakpoint
CREATE TYPE "public"."attendance_status" AS ENUM('PRESENT', 'ABSENT', 'LATE', 'ON_LEAVE');--> statement-breakpoint
CREATE TYPE "public"."employee_level" AS ENUM('EMPLOYEE', 'SUPERVISOR', 'CHIEF', 'HR');--> statement-breakpoint
CREATE TYPE "public"."employee_role" AS ENUM('USER', 'APPROVER', 'ADMIN');--> statement-breakpoint
CREATE TYPE "public"."employment_type" AS ENUM('FULL_TIME', 'PROBATION', 'INTERN');--> statement-breakpoint
CREATE TYPE "public"."leave_chain_request_status" AS ENUM('PENDING_SIGNATURE', 'QUEUED', 'SENDING', 'WAITING_CONFIRMATION', 'CONFIRMED', 'FAILED', 'EXPIRED');--> statement-breakpoint
CREATE TYPE "public"."leave_type" AS ENUM('Sakit', 'Izin', 'Cuti');--> statement-breakpoint
CREATE TYPE "public"."multisig_role" AS ENUM('NONE', 'SUPERVISOR', 'CHIEF', 'HR');--> statement-breakpoint
CREATE TYPE "public"."request_status" AS ENUM('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."request_type" AS ENUM('OVERTIME', 'LEAVE');--> statement-breakpoint
CREATE TABLE "approvals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_type" "request_type" NOT NULL,
	"request_id" uuid NOT NULL,
	"approver_id" uuid NOT NULL,
	"approver_level" "employee_level" NOT NULL,
	"stage" integer NOT NULL,
	"status" "request_status" DEFAULT 'PENDING' NOT NULL,
	"comments" text,
	"comments_hash" varchar(66),
	"signature" text,
	"signature_r" varchar(66),
	"signature_s" varchar(66),
	"signature_v" integer,
	"signed_at" timestamp with time zone,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now(),
	"blockchain_tx_hash" varchar(66),
	"blockchain_confirmed_at" timestamp with time zone,
	"blockchain_synced" boolean DEFAULT false
);
--> statement-breakpoint
CREATE TABLE "approver_roles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"wallet_address" varchar(42) NOT NULL,
	"employee_id" uuid,
	"role" "multisig_role" DEFAULT 'NONE' NOT NULL,
	"assigned_by" uuid,
	"assigned_at" timestamp with time zone DEFAULT now(),
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "attendance_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"employee_id" uuid NOT NULL,
	"check_in_at" timestamp with time zone NOT NULL,
	"check_in_photo" text,
	"check_out_at" timestamp with time zone,
	"check_out_photo" text,
	"date" varchar(10) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "uq_attendance_employee_date" UNIQUE("employee_id","date")
);
--> statement-breakpoint
CREATE TABLE "auth_nonces" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"wallet_address" varchar(42) NOT NULL,
	"nonce" varchar(160) NOT NULL,
	"message" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "auth_nonces_nonce_unique" UNIQUE("nonce")
);
--> statement-breakpoint
CREATE TABLE "department_approvers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"department_id" uuid NOT NULL,
	"employee_id" uuid NOT NULL,
	"approver_stage" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "departments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(100) NOT NULL,
	"code" varchar(10) NOT NULL,
	"description" text,
	CONSTRAINT "departments_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "employees" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"full_name" varchar(100) NOT NULL,
	"email" varchar(255) NOT NULL,
	"phone" varchar(20) NOT NULL,
	"employment_type" "employment_type" NOT NULL,
	"level" "employee_level" NOT NULL,
	"role" "employee_role" NOT NULL,
	"department_id" uuid NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "employees_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "leave_chain_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"leave_request_id" uuid,
	"requester_address" varchar(42) NOT NULL,
	"request_id" varchar(66) NOT NULL,
	"leave_type" text NOT NULL,
	"start_date" bigint NOT NULL,
	"end_date" bigint NOT NULL,
	"leave_days" integer NOT NULL,
	"reason" text NOT NULL,
	"doc_hash" varchar(66) NOT NULL,
	"nonce" varchar(66) NOT NULL,
	"deadline" bigint NOT NULL,
	"status" "leave_chain_request_status" DEFAULT 'PENDING_SIGNATURE' NOT NULL,
	"signature" text,
	"tx_hash" varchar(66),
	"expires_at" timestamp with time zone NOT NULL,
	"signed_at" timestamp with time zone,
	"sent_at" timestamp with time zone,
	"confirmed_at" timestamp with time zone,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"next_run_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "leave_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"requester_id" uuid NOT NULL,
	"status" "request_status" DEFAULT 'PENDING' NOT NULL,
	"leave_type" "leave_type" NOT NULL,
	"leave_start_date" date NOT NULL,
	"leave_end_date" date NOT NULL,
	"leave_days" integer NOT NULL,
	"leave_reason" text NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	"blockchain_tx_hash" varchar(66),
	"blockchain_status" varchar(50),
	CONSTRAINT "chk_leave_dates" CHECK ("leave_requests"."leave_end_date" >= "leave_requests"."leave_start_date")
);
--> statement-breakpoint
CREATE TABLE "multisig_approvals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id" varchar(66) NOT NULL,
	"leave_request_id" uuid,
	"approver_address" varchar(42) NOT NULL,
	"approver_role" "multisig_role" NOT NULL,
	"signature" text,
	"tx_hash" varchar(66),
	"approved_at" timestamp with time zone DEFAULT now(),
	"on_chain_confirmed" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "multisig_request_state" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id" varchar(66) NOT NULL,
	"leave_request_id" uuid,
	"approval_count" integer DEFAULT 0 NOT NULL,
	"threshold" integer DEFAULT 3 NOT NULL,
	"partial_notified" boolean DEFAULT false NOT NULL,
	"threshold_reached" boolean DEFAULT false NOT NULL,
	"executed" boolean DEFAULT false NOT NULL,
	"execute_tx_hash" varchar(66),
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "overtime_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"requester_id" uuid NOT NULL,
	"status" "request_status" DEFAULT 'PENDING' NOT NULL,
	"overtime_date" date NOT NULL,
	"overtime_start_time" time NOT NULL,
	"overtime_end_time" time NOT NULL,
	"overtime_hours" integer NOT NULL,
	"overtime_reason" text NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	"blockchain_tx_hash" varchar(66),
	"blockchain_status" varchar(50),
	CONSTRAINT "chk_overtime_time" CHECK ("overtime_requests"."overtime_end_time" > "overtime_requests"."overtime_start_time")
);
--> statement-breakpoint
CREATE TABLE "request_attachments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_type" "request_type",
	"request_id" uuid,
	"uploader_id" uuid NOT NULL,
	"cid" varchar(100) NOT NULL,
	"url" varchar(500) NOT NULL,
	"name" varchar(255) NOT NULL,
	"mime_type" varchar(120) NOT NULL,
	"size" integer NOT NULL,
	"linked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "user_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"employee_id" uuid NOT NULL,
	"wallet_address" varchar(42) NOT NULL,
	"session_token" varchar(500) NOT NULL,
	"refresh_token" varchar(500),
	"expires_at" timestamp with time zone NOT NULL,
	"last_activity" timestamp with time zone DEFAULT now(),
	"ip_address" varchar(45),
	"user_agent" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "user_sessions_session_token_unique" UNIQUE("session_token"),
	CONSTRAINT "user_sessions_refresh_token_unique" UNIQUE("refresh_token")
);
--> statement-breakpoint
CREATE TABLE "wallets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"employee_id" uuid NOT NULL,
	"address" varchar(42) NOT NULL,
	"is_primary" boolean DEFAULT false NOT NULL,
	"is_verified" boolean DEFAULT false NOT NULL,
	"nickname" varchar(100),
	"wallet_type" varchar(50),
	"last_used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_approver_id_employees_id_fk" FOREIGN KEY ("approver_id") REFERENCES "public"."employees"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "approver_roles" ADD CONSTRAINT "approver_roles_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "approver_roles" ADD CONSTRAINT "approver_roles_assigned_by_employees_id_fk" FOREIGN KEY ("assigned_by") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "department_approvers" ADD CONSTRAINT "department_approvers_department_id_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "department_approvers" ADD CONSTRAINT "department_approvers_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employees" ADD CONSTRAINT "employees_department_id_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_chain_requests" ADD CONSTRAINT "leave_chain_requests_leave_request_id_leave_requests_id_fk" FOREIGN KEY ("leave_request_id") REFERENCES "public"."leave_requests"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_requester_id_employees_id_fk" FOREIGN KEY ("requester_id") REFERENCES "public"."employees"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "multisig_approvals" ADD CONSTRAINT "multisig_approvals_leave_request_id_leave_requests_id_fk" FOREIGN KEY ("leave_request_id") REFERENCES "public"."leave_requests"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "multisig_request_state" ADD CONSTRAINT "multisig_request_state_leave_request_id_leave_requests_id_fk" FOREIGN KEY ("leave_request_id") REFERENCES "public"."leave_requests"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "overtime_requests" ADD CONSTRAINT "overtime_requests_requester_id_employees_id_fk" FOREIGN KEY ("requester_id") REFERENCES "public"."employees"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_attachments" ADD CONSTRAINT "request_attachments_uploader_id_employees_id_fk" FOREIGN KEY ("uploader_id") REFERENCES "public"."employees"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallets" ADD CONSTRAINT "wallets_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ix_approvals_request" ON "approvals" USING btree ("request_type","request_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_approvals_request_stage" ON "approvals" USING btree ("request_type","request_id","stage");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_approvals_request_approver_stage" ON "approvals" USING btree ("request_type","request_id","approver_id","stage");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_approver_roles_wallet_lower" ON "approver_roles" USING btree (lower("wallet_address"));--> statement-breakpoint
CREATE INDEX "ix_approver_roles_employee" ON "approver_roles" USING btree ("employee_id");--> statement-breakpoint
CREATE INDEX "ix_approver_roles_role" ON "approver_roles" USING btree ("role");--> statement-breakpoint
CREATE INDEX "ix_attendance_employee_date" ON "attendance_records" USING btree ("employee_id","date");--> statement-breakpoint
CREATE INDEX "ix_attendance_date" ON "attendance_records" USING btree ("date");--> statement-breakpoint
CREATE INDEX "ix_auth_nonces_addr" ON "auth_nonces" USING btree ("wallet_address");--> statement-breakpoint
CREATE INDEX "ix_auth_nonces_expiry" ON "auth_nonces" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "ix_dept_approvers_department" ON "department_approvers" USING btree ("department_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_dept_approvers_dept_employee" ON "department_approvers" USING btree ("department_id","employee_id");--> statement-breakpoint
CREATE INDEX "ix_approver_stage" ON "department_approvers" USING btree ("approver_stage");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_leave_chain_requests_request_id" ON "leave_chain_requests" USING btree ("request_id");--> statement-breakpoint
CREATE INDEX "ix_leave_chain_requests_status" ON "leave_chain_requests" USING btree ("status");--> statement-breakpoint
CREATE INDEX "ix_leave_chain_requests_next_run" ON "leave_chain_requests" USING btree ("next_run_at");--> statement-breakpoint
CREATE INDEX "ix_leave_requests_requester" ON "leave_requests" USING btree ("requester_id");--> statement-breakpoint
CREATE INDEX "ix_leave_requests_status" ON "leave_requests" USING btree ("status");--> statement-breakpoint
CREATE INDEX "ix_leave_requests_type" ON "leave_requests" USING btree ("leave_type");--> statement-breakpoint
CREATE INDEX "ix_multisig_approvals_request" ON "multisig_approvals" USING btree ("request_id");--> statement-breakpoint
CREATE INDEX "ix_multisig_approvals_leave_request" ON "multisig_approvals" USING btree ("leave_request_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_multisig_approvals_request_approver" ON "multisig_approvals" USING btree ("request_id",lower("approver_address"));--> statement-breakpoint
CREATE UNIQUE INDEX "ux_multisig_request_state_request_id" ON "multisig_request_state" USING btree ("request_id");--> statement-breakpoint
CREATE INDEX "ix_multisig_request_state_leave_request" ON "multisig_request_state" USING btree ("leave_request_id");--> statement-breakpoint
CREATE INDEX "ix_overtime_requests_requester" ON "overtime_requests" USING btree ("requester_id");--> statement-breakpoint
CREATE INDEX "ix_overtime_requests_status" ON "overtime_requests" USING btree ("status");--> statement-breakpoint
CREATE INDEX "ix_overtime_requests_date" ON "overtime_requests" USING btree ("overtime_date");--> statement-breakpoint
CREATE INDEX "ix_request_attachments_request" ON "request_attachments" USING btree ("request_type","request_id");--> statement-breakpoint
CREATE INDEX "ix_request_attachments_uploader" ON "request_attachments" USING btree ("uploader_id");--> statement-breakpoint
CREATE INDEX "ix_sessions_employee_active" ON "user_sessions" USING btree ("employee_id") WHERE "user_sessions"."is_active" = true;--> statement-breakpoint
CREATE UNIQUE INDEX "ux_wallets_address_lower" ON "wallets" USING btree (lower("address"));--> statement-breakpoint
CREATE UNIQUE INDEX "ux_wallets_primary_per_employee" ON "wallets" USING btree ("employee_id") WHERE "wallets"."is_primary" = true;--> statement-breakpoint
CREATE INDEX "ix_wallets_employee" ON "wallets" USING btree ("employee_id");
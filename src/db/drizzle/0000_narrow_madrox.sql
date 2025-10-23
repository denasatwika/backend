DO $$
BEGIN
	IF NOT EXISTS (
		SELECT 1
		FROM pg_type t
		JOIN pg_namespace n ON n.oid = t.typnamespace
		WHERE t.typname = 'employee_level'
		  AND n.nspname = 'public'
	) THEN
		CREATE TYPE "public"."employee_level" AS ENUM('EMPLOYEE', 'SUPERVISOR', 'CHIEF', 'HR');
	END IF;
END $$;
--> statement-breakpoint
DO $$
BEGIN
	IF NOT EXISTS (
		SELECT 1
		FROM pg_type t
		JOIN pg_namespace n ON n.oid = t.typnamespace
		WHERE t.typname = 'employment_type'
		  AND n.nspname = 'public'
	) THEN
		CREATE TYPE "public"."employment_type" AS ENUM('FULL_TIME', 'PROBATION', 'INTERN');
	END IF;
END $$;
--> statement-breakpoint
DO $$
BEGIN
	IF NOT EXISTS (
		SELECT 1
		FROM pg_type t
		JOIN pg_namespace n ON n.oid = t.typnamespace
		WHERE t.typname = 'leave_type'
		  AND n.nspname = 'public'
	) THEN
		CREATE TYPE "public"."leave_type" AS ENUM('ANNUAL', 'SICK', 'UNPAID', 'EMERGENCY', 'MATERNITY', 'PATERNITY');
	END IF;
END $$;
--> statement-breakpoint
DO $$
BEGIN
	IF NOT EXISTS (
		SELECT 1
		FROM pg_type t
		JOIN pg_namespace n ON n.oid = t.typnamespace
		WHERE t.typname = 'request_status'
		  AND n.nspname = 'public'
	) THEN
		CREATE TYPE "public"."request_status" AS ENUM('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');
	END IF;
END $$;
--> statement-breakpoint
DO $$
BEGIN
	IF NOT EXISTS (
		SELECT 1
		FROM pg_type t
		JOIN pg_namespace n ON n.oid = t.typnamespace
		WHERE t.typname = 'request_type'
		  AND n.nspname = 'public'
	) THEN
		CREATE TYPE "public"."request_type" AS ENUM('OVERTIME', 'LEAVE');
	END IF;
END $$;
--> statement-breakpoint
CREATE TABLE "approvals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id" uuid NOT NULL,
	"approver_id" uuid NOT NULL,
	"approver_level" "employee_level" NOT NULL,
	"stage" integer NOT NULL,
	"status" "request_status" DEFAULT 'PENDING' NOT NULL,
	"comments" text,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now()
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
	"department_id" uuid NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "employees_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"requester_id" uuid NOT NULL,
	"type" "request_type" NOT NULL,
	"status" "request_status" DEFAULT 'PENDING' NOT NULL,
	"overtime_date" date,
	"overtime_start_time" time,
	"overtime_end_time" time,
	"overtime_hours" integer,
	"overtime_reason" text,
	"leave_type" "leave_type",
	"leave_start_date" date,
	"leave_end_date" date,
	"leave_days" integer,
	"leave_reason" text,
	"notes" text,
	"attachment_url" varchar(500),
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "chk_overtime_time" CHECK (("requests"."overtime_start_time" IS NULL OR "requests"."overtime_end_time" IS NULL)
        OR ("requests"."overtime_end_time" > "requests"."overtime_start_time")),
	CONSTRAINT "chk_leave_dates" CHECK (("requests"."leave_start_date" IS NULL OR "requests"."leave_end_date" IS NULL)
        OR ("requests"."leave_end_date" >= "requests"."leave_start_date"))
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
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_request_id_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_approver_id_employees_id_fk" FOREIGN KEY ("approver_id") REFERENCES "public"."employees"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employees" ADD CONSTRAINT "employees_department_id_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requests" ADD CONSTRAINT "requests_requester_id_employees_id_fk" FOREIGN KEY ("requester_id") REFERENCES "public"."employees"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallets" ADD CONSTRAINT "wallets_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ix_approvals_request" ON "approvals" USING btree ("request_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_approvals_request_stage" ON "approvals" USING btree ("request_id","stage");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_approvals_request_approver_stage" ON "approvals" USING btree ("request_id","approver_id","stage");--> statement-breakpoint
CREATE INDEX "ix_auth_nonces_addr" ON "auth_nonces" USING btree ("wallet_address");--> statement-breakpoint
CREATE INDEX "ix_auth_nonces_expiry" ON "auth_nonces" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "ix_requests_requester" ON "requests" USING btree ("requester_id");--> statement-breakpoint
CREATE INDEX "ix_requests_type" ON "requests" USING btree ("type");--> statement-breakpoint
CREATE INDEX "ix_sessions_employee_active" ON "user_sessions" USING btree ("employee_id") WHERE "user_sessions"."is_active" = true;--> statement-breakpoint
CREATE UNIQUE INDEX "ux_wallets_address_lower" ON "wallets" USING btree (lower("address"));--> statement-breakpoint
CREATE UNIQUE INDEX "ux_wallets_primary_per_employee" ON "wallets" USING btree ("employee_id") WHERE "wallets"."is_primary" = true;--> statement-breakpoint
CREATE INDEX "ix_wallets_employee" ON "wallets" USING btree ("employee_id");

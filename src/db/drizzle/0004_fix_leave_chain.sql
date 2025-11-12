-- Check and create enum only if it doesn't exist
DO $$ BEGIN
 CREATE TYPE "public"."leave_chain_request_status" AS ENUM('PENDING_SIGNATURE', 'QUEUED', 'SENDING', 'WAITING_CONFIRMATION', 'CONFIRMED', 'FAILED', 'EXPIRED');
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint

-- Drop table if exists (for clean state)
DROP TABLE IF EXISTS "leave_chain_requests" CASCADE;
--> statement-breakpoint

-- Create table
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
	"updated_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "leave_chain_requests_request_id_unique" UNIQUE("request_id")
);
--> statement-breakpoint

-- Create indexes
CREATE INDEX IF NOT EXISTS "ix_leave_chain_requests_status" ON "leave_chain_requests" ("status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ix_leave_chain_requests_next_run" ON "leave_chain_requests" ("next_run_at");
--> statement-breakpoint

-- Add foreign key
DO $$ BEGIN
 ALTER TABLE "leave_chain_requests" ADD CONSTRAINT "leave_chain_requests_leave_request_id_leave_requests_id_fk" FOREIGN KEY ("leave_request_id") REFERENCES "leave_requests"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;

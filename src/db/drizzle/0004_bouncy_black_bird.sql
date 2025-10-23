ALTER TABLE "approvals" ADD COLUMN "request_type" "request_type";--> statement-breakpoint
ALTER TABLE "leave_requests" ADD COLUMN "id" uuid;--> statement-breakpoint
ALTER TABLE "leave_requests" ADD COLUMN "requester_id" uuid;--> statement-breakpoint
ALTER TABLE "leave_requests" ADD COLUMN "status" "request_status";--> statement-breakpoint
ALTER TABLE "leave_requests" ADD COLUMN "notes" text;--> statement-breakpoint
ALTER TABLE "leave_requests" ADD COLUMN "attachment_url" varchar(500);--> statement-breakpoint
ALTER TABLE "leave_requests" ADD COLUMN "attachment_cid" varchar(100);--> statement-breakpoint
ALTER TABLE "leave_requests" ADD COLUMN "attachment_name" varchar(255);--> statement-breakpoint
ALTER TABLE "leave_requests" ADD COLUMN "attachment_mime_type" varchar(120);--> statement-breakpoint
ALTER TABLE "leave_requests" ADD COLUMN "attachment_size" integer;--> statement-breakpoint
ALTER TABLE "leave_requests" ADD COLUMN "created_at" timestamp with time zone DEFAULT now();--> statement-breakpoint
ALTER TABLE "leave_requests" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now();--> statement-breakpoint
ALTER TABLE "overtime_requests" ADD COLUMN "id" uuid;--> statement-breakpoint
ALTER TABLE "overtime_requests" ADD COLUMN "requester_id" uuid;--> statement-breakpoint
ALTER TABLE "overtime_requests" ADD COLUMN "status" "request_status";--> statement-breakpoint
ALTER TABLE "overtime_requests" ADD COLUMN "notes" text;--> statement-breakpoint
ALTER TABLE "overtime_requests" ADD COLUMN "attachment_url" varchar(500);--> statement-breakpoint
ALTER TABLE "overtime_requests" ADD COLUMN "attachment_cid" varchar(100);--> statement-breakpoint
ALTER TABLE "overtime_requests" ADD COLUMN "attachment_name" varchar(255);--> statement-breakpoint
ALTER TABLE "overtime_requests" ADD COLUMN "attachment_mime_type" varchar(120);--> statement-breakpoint
ALTER TABLE "overtime_requests" ADD COLUMN "attachment_size" integer;--> statement-breakpoint
ALTER TABLE "overtime_requests" ADD COLUMN "created_at" timestamp with time zone DEFAULT now();--> statement-breakpoint
ALTER TABLE "overtime_requests" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now();--> statement-breakpoint
UPDATE "leave_requests" lr
SET
	"id" = lr."request_id",
	"requester_id" = r."requester_id",
	"status" = r."status",
	"notes" = r."notes",
	"attachment_url" = r."attachment_url",
	"attachment_cid" = r."attachment_cid",
	"attachment_name" = r."attachment_name",
	"attachment_mime_type" = r."attachment_mime_type",
	"attachment_size" = r."attachment_size",
	"created_at" = r."created_at",
	"updated_at" = r."updated_at"
FROM "requests" r
WHERE lr."request_id" = r."id";--> statement-breakpoint
UPDATE "overtime_requests" orq
SET
	"id" = orq."request_id",
	"requester_id" = r."requester_id",
	"status" = r."status",
	"notes" = r."notes",
	"attachment_url" = r."attachment_url",
	"attachment_cid" = r."attachment_cid",
	"attachment_name" = r."attachment_name",
	"attachment_mime_type" = r."attachment_mime_type",
	"attachment_size" = r."attachment_size",
	"created_at" = r."created_at",
	"updated_at" = r."updated_at"
FROM "requests" r
WHERE orq."request_id" = r."id";--> statement-breakpoint
UPDATE "approvals" a
SET "request_type" = r."type"
FROM "requests" r
WHERE a."request_id" = r."id";--> statement-breakpoint
ALTER TABLE "leave_requests"
	ALTER COLUMN "id" SET DEFAULT gen_random_uuid(),
	ALTER COLUMN "id" SET NOT NULL,
	ALTER COLUMN "requester_id" SET NOT NULL,
	ALTER COLUMN "status" SET DEFAULT 'PENDING',
	ALTER COLUMN "status" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "overtime_requests"
	ALTER COLUMN "id" SET DEFAULT gen_random_uuid(),
	ALTER COLUMN "id" SET NOT NULL,
	ALTER COLUMN "requester_id" SET NOT NULL,
	ALTER COLUMN "status" SET DEFAULT 'PENDING',
	ALTER COLUMN "status" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "approvals" ALTER COLUMN "request_type" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "approvals" DROP CONSTRAINT IF EXISTS "approvals_request_id_requests_id_fk";--> statement-breakpoint
ALTER TABLE "leave_requests" DROP CONSTRAINT IF EXISTS "leave_requests_request_id_requests_id_fk";--> statement-breakpoint
ALTER TABLE "overtime_requests" DROP CONSTRAINT IF EXISTS "overtime_requests_request_id_requests_id_fk";--> statement-breakpoint
ALTER TABLE "leave_requests" DROP CONSTRAINT IF EXISTS "leave_requests_pkey";--> statement-breakpoint
ALTER TABLE "overtime_requests" DROP CONSTRAINT IF EXISTS "overtime_requests_pkey";--> statement-breakpoint
DROP INDEX IF EXISTS "ix_approvals_request";--> statement-breakpoint
DROP INDEX IF EXISTS "ux_approvals_request_stage";--> statement-breakpoint
DROP INDEX IF EXISTS "ux_approvals_request_approver_stage";--> statement-breakpoint
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_pkey" PRIMARY KEY ("id");--> statement-breakpoint
ALTER TABLE "overtime_requests" ADD CONSTRAINT "overtime_requests_pkey" PRIMARY KEY ("id");--> statement-breakpoint
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_requester_id_employees_id_fk" FOREIGN KEY ("requester_id") REFERENCES "public"."employees"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "overtime_requests" ADD CONSTRAINT "overtime_requests_requester_id_employees_id_fk" FOREIGN KEY ("requester_id") REFERENCES "public"."employees"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ix_leave_requests_requester" ON "leave_requests" USING btree ("requester_id");--> statement-breakpoint
CREATE INDEX "ix_leave_requests_status" ON "leave_requests" USING btree ("status");--> statement-breakpoint
CREATE INDEX "ix_overtime_requests_requester" ON "overtime_requests" USING btree ("requester_id");--> statement-breakpoint
CREATE INDEX "ix_overtime_requests_status" ON "overtime_requests" USING btree ("status");--> statement-breakpoint
CREATE INDEX "ix_approvals_request" ON "approvals" USING btree ("request_type","request_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_approvals_request_stage" ON "approvals" USING btree ("request_type","request_id","stage");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_approvals_request_approver_stage" ON "approvals" USING btree ("request_type","request_id","approver_id","stage");--> statement-breakpoint
ALTER TABLE "leave_requests" DROP COLUMN "request_id";--> statement-breakpoint
ALTER TABLE "overtime_requests" DROP COLUMN "request_id";--> statement-breakpoint
DROP TABLE "requests";

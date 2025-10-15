CREATE TABLE "leave_requests" (
	"request_id" uuid PRIMARY KEY NOT NULL,
	"leave_type" "leave_type" NOT NULL,
	"leave_start_date" date NOT NULL,
	"leave_end_date" date NOT NULL,
	"leave_days" integer NOT NULL,
	"leave_reason" text NOT NULL,
	CONSTRAINT "chk_leave_dates" CHECK ("leave_requests"."leave_end_date" >= "leave_requests"."leave_start_date")
);
--> statement-breakpoint
CREATE TABLE "overtime_requests" (
	"request_id" uuid PRIMARY KEY NOT NULL,
	"overtime_date" date NOT NULL,
	"overtime_start_time" time NOT NULL,
	"overtime_end_time" time NOT NULL,
	"overtime_hours" integer NOT NULL,
	"overtime_reason" text NOT NULL,
	CONSTRAINT "chk_overtime_time" CHECK ("overtime_requests"."overtime_end_time" > "overtime_requests"."overtime_start_time")
);
--> statement-breakpoint
ALTER TABLE "requests" DROP CONSTRAINT "chk_overtime_time";--> statement-breakpoint
ALTER TABLE "requests" DROP CONSTRAINT "chk_leave_dates";--> statement-breakpoint
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_request_id_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "overtime_requests" ADD CONSTRAINT "overtime_requests_request_id_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ix_leave_requests_type" ON "leave_requests" USING btree ("leave_type");--> statement-breakpoint
CREATE INDEX "ix_overtime_requests_date" ON "overtime_requests" USING btree ("overtime_date");--> statement-breakpoint
ALTER TABLE "requests" DROP COLUMN "overtime_date";--> statement-breakpoint
ALTER TABLE "requests" DROP COLUMN "overtime_start_time";--> statement-breakpoint
ALTER TABLE "requests" DROP COLUMN "overtime_end_time";--> statement-breakpoint
ALTER TABLE "requests" DROP COLUMN "overtime_hours";--> statement-breakpoint
ALTER TABLE "requests" DROP COLUMN "overtime_reason";--> statement-breakpoint
ALTER TABLE "requests" DROP COLUMN "leave_type";--> statement-breakpoint
ALTER TABLE "requests" DROP COLUMN "leave_start_date";--> statement-breakpoint
ALTER TABLE "requests" DROP COLUMN "leave_end_date";--> statement-breakpoint
ALTER TABLE "requests" DROP COLUMN "leave_days";--> statement-breakpoint
ALTER TABLE "requests" DROP COLUMN "leave_reason";
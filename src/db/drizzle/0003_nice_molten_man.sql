ALTER TABLE "requests" ADD COLUMN "attachment_cid" varchar(100);--> statement-breakpoint
ALTER TABLE "requests" ADD COLUMN "attachment_name" varchar(255);--> statement-breakpoint
ALTER TABLE "requests" ADD COLUMN "attachment_mime_type" varchar(120);--> statement-breakpoint
ALTER TABLE "requests" ADD COLUMN "attachment_size" integer;
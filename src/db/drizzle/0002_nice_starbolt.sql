ALTER TABLE "approvals" ADD COLUMN "comments_hash" varchar(66);--> statement-breakpoint
ALTER TABLE "approvals" ADD COLUMN "signature" text;--> statement-breakpoint
ALTER TABLE "approvals" ADD COLUMN "signature_r" varchar(66);--> statement-breakpoint
ALTER TABLE "approvals" ADD COLUMN "signature_s" varchar(66);--> statement-breakpoint
ALTER TABLE "approvals" ADD COLUMN "signature_v" integer;--> statement-breakpoint
ALTER TABLE "approvals" ADD COLUMN "signed_at" timestamp with time zone;
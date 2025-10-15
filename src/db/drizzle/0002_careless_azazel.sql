ALTER TABLE "leave_requests" ALTER COLUMN "leave_type" SET DATA TYPE text;--> statement-breakpoint
UPDATE "leave_requests"
SET "leave_type" = CASE
    WHEN "leave_type" = 'ANNUAL' THEN 'Cuti'
    WHEN "leave_type" = 'SICK' THEN 'Sakit'
    WHEN "leave_type" IN ('UNPAID', 'EMERGENCY') THEN 'Izin'
    WHEN "leave_type" IN ('MATERNITY', 'PATERNITY') THEN 'Cuti'
    ELSE "leave_type"
END;--> statement-breakpoint
DROP TYPE "public"."leave_type";--> statement-breakpoint
CREATE TYPE "public"."leave_type" AS ENUM('Sakit', 'Izin', 'Cuti');--> statement-breakpoint
ALTER TABLE "leave_requests" ALTER COLUMN "leave_type" SET DATA TYPE "public"."leave_type" USING "leave_type"::"public"."leave_type";

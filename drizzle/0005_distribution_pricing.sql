CREATE SEQUENCE "public"."delivery_note_sequence" INCREMENT BY 1 MINVALUE 1 MAXVALUE 999999999 START WITH 1 CACHE 1;--> statement-breakpoint
SELECT setval('public.delivery_note_sequence', greatest(previous_number, 1), previous_number > 0)
FROM (
	SELECT coalesce(max(substring(trim("delivery_note_no") from '[0-9]+$')::bigint), 0) AS previous_number
	FROM "shipment" WHERE trim("delivery_note_no") ~* '^SJ-([0-9]{4}-[0-9]{2}-)?[0-9]{1,9}$'
) existing;--> statement-breakpoint
ALTER TABLE "shipment_item" ADD COLUMN "quoted_price_per_kg" numeric(12, 2);--> statement-breakpoint
ALTER TABLE "shipment_item" ADD COLUMN "final_price_per_kg" numeric(12, 2);
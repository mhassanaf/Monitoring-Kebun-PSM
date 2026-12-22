ALTER TABLE "sale_item" ADD COLUMN "fruit_count" integer;--> statement-breakpoint
ALTER TABLE "shipment_item" ADD COLUMN "received_fruit_count" integer;--> statement-breakpoint
ALTER TABLE "stock_batch" ADD COLUMN "losses" jsonb;
CREATE TABLE "harvest_dispatch" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"farm_id" uuid NOT NULL,
	"harvested_on" date NOT NULL,
	"fruit_count" integer NOT NULL,
	"weight_kg" numeric(12, 2) NOT NULL,
	"legacy" boolean DEFAULT false NOT NULL,
	"receipt" jsonb,
	"recorded_at" timestamp DEFAULT now() NOT NULL,
	"recorded_by" text NOT NULL,
	CONSTRAINT "harvest_dispatch_code_unique" UNIQUE("code")
);
--> statement-breakpoint
ALTER TABLE "phase_record" ADD COLUMN "harvest_dispatch_id" uuid;--> statement-breakpoint
ALTER TABLE "stock_batch" ADD COLUMN "harvest_dispatch_id" uuid;--> statement-breakpoint
ALTER TABLE "harvest_dispatch" ADD CONSTRAINT "harvest_dispatch_farm_id_farm_id_fk" FOREIGN KEY ("farm_id") REFERENCES "public"."farm"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "harvest_dispatch" ADD CONSTRAINT "harvest_dispatch_recorded_by_user_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "phase_record" ADD CONSTRAINT "phase_record_harvest_dispatch_id_harvest_dispatch_id_fk" FOREIGN KEY ("harvest_dispatch_id") REFERENCES "public"."harvest_dispatch"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_batch" ADD CONSTRAINT "stock_batch_harvest_dispatch_id_harvest_dispatch_id_fk" FOREIGN KEY ("harvest_dispatch_id") REFERENCES "public"."harvest_dispatch"("id") ON DELETE no action ON UPDATE no action;
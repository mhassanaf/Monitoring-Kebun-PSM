ALTER TABLE "audit_log" ADD COLUMN "record_label" text;--> statement-breakpoint
CREATE INDEX "audit_log_chronology_idx" ON "audit_log" USING btree ("changed_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "audit_log_record_history_idx" ON "audit_log" USING btree ("table_name","record_id","changed_at" DESC NULLS LAST,"id" DESC NULLS LAST);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.audit_psm_operational_change() RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
	actor_id text := nullif(current_setting('psm.audit_actor_id', true), '');
	before_image jsonb := '{}'::jsonb;
	after_image jsonb := '{}'::jsonb;
	before_values jsonb;
	after_values jsonb;
	record_image jsonb;
	record_label text;
BEGIN
	-- Maintenance and seed commands run outside a PSM request.
	IF actor_id IS NULL THEN
		RETURN NULL;
	END IF;

	IF TG_OP <> 'INSERT' THEN
		before_image := to_jsonb(OLD);
	END IF;
	IF TG_OP <> 'DELETE' THEN
		after_image := to_jsonb(NEW);
	END IF;

	IF before_image = after_image THEN
		RETURN NULL;
	END IF;

	-- An update stores its changed fields. Inserts and deletes store one full image.
	SELECT coalesce(jsonb_object_agg(field.key, field.value), '{}'::jsonb)
	INTO before_values
	FROM jsonb_each(before_image) AS field
	WHERE field.value IS DISTINCT FROM (after_image -> field.key);

	SELECT coalesce(jsonb_object_agg(field.key, field.value), '{}'::jsonb)
	INTO after_values
	FROM jsonb_each(after_image) AS field
	WHERE field.value IS DISTINCT FROM (before_image -> field.key);

	-- Keep a snapshot of the visible reference even after the source row is deleted.
	record_image := CASE WHEN TG_OP = 'DELETE' THEN before_image ELSE after_image END;
	record_label := coalesce(
		record_image->>'delivery_note_no', record_image->>'invoice_no',
		record_image->>'batch_code', record_image->>'code', record_image->>'name',
		CASE TG_TABLE_NAME
			WHEN 'phase_record' THEN (SELECT code FROM public.tree WHERE id = (record_image->>'tree_id')::uuid)
			WHEN 'tree_measurement' THEN (SELECT code FROM public.tree WHERE id = (record_image->>'tree_id')::uuid)
			WHEN 'shipment_item' THEN (SELECT delivery_note_no FROM public.shipment WHERE id = (record_image->>'shipment_id')::uuid)
			WHEN 'sale_item' THEN (SELECT invoice_no FROM public.sale WHERE id = (record_image->>'sale_id')::uuid)
			WHEN 'payment' THEN (SELECT invoice_no FROM public.sale WHERE id = (record_image->>'sale_id')::uuid)
		END
	);

	INSERT INTO public.audit_log
		(user_id, table_name, record_id, record_label, operation, old_values, new_values, reason, changed_at)
	VALUES
		(actor_id, TG_TABLE_NAME, coalesce(after_image ->> 'id', before_image ->> 'id')::uuid,
		record_label, lower(TG_OP), before_values, after_values,
		CASE TG_OP
			WHEN 'INSERT' THEN 'Catatan dibuat.'
			WHEN 'UPDATE' THEN 'Catatan diperbarui.'
			WHEN 'DELETE' THEN 'Catatan dihapus.'
		END,
		clock_timestamp() AT TIME ZONE 'UTC');

	RETURN NULL;
END;
$$;

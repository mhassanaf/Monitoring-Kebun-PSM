ALTER TABLE "audit_log" ADD COLUMN "operation" text;
--> statement-breakpoint
CREATE FUNCTION public.audit_psm_operational_change() RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
	actor_id text := nullif(current_setting('psm.audit_actor_id', true), '');
	before_image jsonb := '{}'::jsonb;
	after_image jsonb := '{}'::jsonb;
	before_values jsonb;
	after_values jsonb;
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

	INSERT INTO public.audit_log
		(user_id, table_name, record_id, operation, old_values, new_values, reason, changed_at)
	VALUES
		(actor_id, TG_TABLE_NAME, coalesce(after_image ->> 'id', before_image ->> 'id')::uuid,
		lower(TG_OP), before_values, after_values,
		CASE TG_OP
			WHEN 'INSERT' THEN 'Catatan dibuat.'
			WHEN 'UPDATE' THEN 'Catatan diperbarui.'
			WHEN 'DELETE' THEN 'Catatan dihapus.'
		END,
		clock_timestamp() AT TIME ZONE 'UTC');

	RETURN NULL;
END;
$$;
--> statement-breakpoint
DO $$
DECLARE
	target text;
BEGIN
	-- Access and review decisions also have their own domain-level history.
	-- Account, session and token tables are excluded from row snapshots.
	FOREACH target IN ARRAY ARRAY[
		'farm', 'block', 'tree', 'tree_measurement', 'phase_record', 'harvest_dispatch',
		'warehouse', 'grade', 'buyer', 'stock_batch', 'shipment', 'shipment_item',
		'sale', 'sale_item', 'payment', 'record_review'
	]
	LOOP
		EXECUTE format(
			'CREATE TRIGGER audit_psm_operational_change
			AFTER INSERT OR UPDATE OR DELETE ON public.%I
			FOR EACH ROW EXECUTE FUNCTION public.audit_psm_operational_change()',
			target
		);
	END LOOP;
END;
$$;

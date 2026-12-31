ALTER TABLE measurement_units ADD COLUMN IF NOT EXISTS is_default boolean NOT NULL DEFAULT false;
--> statement-breakpoint
-- Keep this list the same as DEFAULT_UNITS in src/services/provision.ts.
-- A club's own unit with the same code and symbol becomes the default one, so parameters using it are unaffected.
-- If the symbol differs, the code means something else to that club and its unit is left alone.
INSERT INTO measurement_units (id, tenant_id, code, name, symbol, is_default)
SELECT gen_random_uuid(), tenant_settings.tenant_id, units.code, units.name, units.symbol, true
FROM tenant_settings
CROSS JOIN (
  VALUES
    ('cm', 'Centimetre', 'cm'),
    ('m', 'Metre', 'm'),
    ('kg', 'Kilogram', 'kg'),
    ('s', 'Second', 's'),
    ('min', 'Minute', 'min'),
    ('bpm', 'Beats per minute', 'bpm'),
    ('percent', 'Percent', '%'),
    ('reps', 'Repetitions', 'reps'),
    ('pts', 'Points', 'pts')
) AS units (code, name, symbol)
ON CONFLICT (tenant_id, code) DO UPDATE
SET name = excluded.name, symbol = excluded.symbol, status = 'active', is_default = true, updated_at = now()
WHERE lower(measurement_units.symbol) = lower(excluded.symbol);

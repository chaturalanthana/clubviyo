INSERT INTO option_items (
  id, tenant_id, option_set_id, code, label, sort_order, status, counts_toward_attendance, created_at, updated_at
)
SELECT
  gen_random_uuid(),
  option_sets.tenant_id,
  option_sets.id,
  'late',
  'Late',
  -- Last in the list. The cap keeps a club that used the largest integer from failing the migration.
  (
    SELECT LEAST(COALESCE(MAX(items.sort_order), -1), 2147483646) + 1
    FROM option_items items
    WHERE items.option_set_id = option_sets.id
  ),
  'active',
  true,
  now(),
  now()
FROM option_sets
WHERE option_sets.code = 'attendance_status'
  AND NOT EXISTS (
    SELECT 1 FROM option_items existing
    WHERE existing.option_set_id = option_sets.id AND lower(existing.code) = 'late'
  )
ON CONFLICT (option_set_id, code) DO NOTHING;

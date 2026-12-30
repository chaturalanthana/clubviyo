ALTER TABLE option_items ADD COLUMN IF NOT EXISTS counts_toward_attendance boolean NOT NULL DEFAULT false;
--> statement-breakpoint
UPDATE option_items
SET counts_toward_attendance = true, updated_at = now()
FROM option_sets
WHERE option_sets.id = option_items.option_set_id
  AND option_sets.code = 'attendance_status'
  AND lower(option_items.code) IN ('present', 'late');

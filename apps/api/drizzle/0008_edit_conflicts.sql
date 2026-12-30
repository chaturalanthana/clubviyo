ALTER TABLE training_attendance ADD COLUMN IF NOT EXISTS other_edit_at timestamptz;
--> statement-breakpoint
ALTER TABLE player_availability ADD COLUMN IF NOT EXISTS other_edit_at timestamptz;
--> statement-breakpoint
ALTER TABLE injuries ADD COLUMN IF NOT EXISTS recorded_by uuid REFERENCES users(id);
--> statement-breakpoint
ALTER TABLE injuries ADD COLUMN IF NOT EXISTS recorded_at timestamptz;
--> statement-breakpoint
ALTER TABLE injuries ADD COLUMN IF NOT EXISTS other_edit_at timestamptz;
--> statement-breakpoint
-- Who edited existing rows before is unknown, so each one counts as another person's edit up to now.
-- The triggers would bump updated_at, and recordings already queued on phones would then conflict.
ALTER TABLE training_attendance DISABLE TRIGGER training_attendance_sync_lock;
--> statement-breakpoint
UPDATE training_attendance SET other_edit_at = updated_at WHERE other_edit_at IS NULL;
--> statement-breakpoint
ALTER TABLE training_attendance ENABLE TRIGGER training_attendance_sync_lock;
--> statement-breakpoint
ALTER TABLE player_availability DISABLE TRIGGER player_availability_sync_lock;
--> statement-breakpoint
UPDATE player_availability SET other_edit_at = updated_at WHERE other_edit_at IS NULL;
--> statement-breakpoint
ALTER TABLE player_availability ENABLE TRIGGER player_availability_sync_lock;
--> statement-breakpoint
ALTER TABLE injuries DISABLE TRIGGER injuries_sync_lock;
--> statement-breakpoint
UPDATE injuries SET other_edit_at = updated_at WHERE other_edit_at IS NULL;
--> statement-breakpoint
ALTER TABLE injuries ENABLE TRIGGER injuries_sync_lock;

ALTER TABLE training_attendance ADD COLUMN IF NOT EXISTS id uuid;
--> statement-breakpoint
ALTER TABLE training_attendance ADD COLUMN IF NOT EXISTS updated_at timestamptz;
--> statement-breakpoint
UPDATE training_attendance SET id = gen_random_uuid() WHERE id IS NULL;
--> statement-breakpoint
UPDATE training_attendance SET updated_at = COALESCE(recorded_at, now()) WHERE updated_at IS NULL;
--> statement-breakpoint
ALTER TABLE training_attendance ALTER COLUMN id SET DEFAULT gen_random_uuid();
--> statement-breakpoint
ALTER TABLE training_attendance ALTER COLUMN id SET NOT NULL;
--> statement-breakpoint
ALTER TABLE training_attendance ALTER COLUMN updated_at SET DEFAULT now();
--> statement-breakpoint
ALTER TABLE training_attendance ALTER COLUMN updated_at SET NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS training_attendance_id_unique ON training_attendance (id);
--> statement-breakpoint
ALTER TABLE match_squad ADD COLUMN IF NOT EXISTS updated_at timestamptz;
--> statement-breakpoint
UPDATE match_squad SET updated_at = now() WHERE updated_at IS NULL;
--> statement-breakpoint
ALTER TABLE match_squad ALTER COLUMN updated_at SET DEFAULT now();
--> statement-breakpoint
ALTER TABLE match_squad ALTER COLUMN updated_at SET NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS client_transactions (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  client_transaction_id uuid NOT NULL,
  user_id uuid REFERENCES users(id),
  type text NOT NULL,
  status text NOT NULL,
  result jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, client_transaction_id)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS client_transactions_tenant_created_idx ON client_transactions (tenant_id, created_at);

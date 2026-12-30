ALTER TABLE tenant_settings ADD COLUMN IF NOT EXISTS offline_normal_hours integer NOT NULL DEFAULT 72;
--> statement-breakpoint
ALTER TABLE tenant_settings ADD COLUMN IF NOT EXISTS offline_medical_hours integer NOT NULL DEFAULT 24;
--> statement-breakpoint
ALTER TABLE squads ADD COLUMN IF NOT EXISTS sport_id uuid;
--> statement-breakpoint
ALTER TABLE player_positions ADD COLUMN IF NOT EXISTS sport_id uuid;
--> statement-breakpoint
ALTER TABLE players ADD COLUMN IF NOT EXISTS jersey_number text;
--> statement-breakpoint
ALTER TABLE match_squad ADD COLUMN IF NOT EXISTS jersey_number text;
--> statement-breakpoint
ALTER TABLE fixtures ADD COLUMN IF NOT EXISTS period text;
--> statement-breakpoint
ALTER TABLE training_attendance ADD COLUMN IF NOT EXISTS remarks text;
--> statement-breakpoint
ALTER TABLE training_attendance ADD COLUMN IF NOT EXISTS recorded_by uuid;
--> statement-breakpoint
ALTER TABLE training_attendance ADD COLUMN IF NOT EXISTS recorded_at timestamptz;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS sports (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  code text NOT NULL,
  name text NOT NULL,
  status text NOT NULL DEFAULT 'active',
  search_text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS sports_tenant_search_idx ON sports (tenant_id, search_text);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS measurement_units (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  code text NOT NULL,
  name text NOT NULL,
  symbol text NOT NULL,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS option_sets (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  code text NOT NULL,
  name text NOT NULL,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS option_items (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  option_set_id uuid NOT NULL REFERENCES option_sets(id),
  code text NOT NULL,
  label text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (option_set_id, code)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS option_items_set_idx ON option_items (tenant_id, option_set_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS parameters (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  code text NOT NULL,
  name text NOT NULL,
  sport_id uuid REFERENCES sports(id),
  status text NOT NULL DEFAULT 'active',
  current_version_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS parameter_versions (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  parameter_id uuid NOT NULL REFERENCES parameters(id),
  version integer NOT NULL,
  value_type text NOT NULL,
  unit_id uuid REFERENCES measurement_units(id),
  option_set_id uuid REFERENCES option_sets(id),
  min_value numeric(12, 4),
  max_value numeric(12, 4),
  scoring_method text NOT NULL DEFAULT 'none',
  scoring_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (parameter_id, version)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS templates (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  code text NOT NULL,
  name text NOT NULL,
  kind text NOT NULL,
  sport_id uuid REFERENCES sports(id),
  status text NOT NULL DEFAULT 'active',
  current_version_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS template_versions (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  template_id uuid NOT NULL REFERENCES templates(id),
  version integer NOT NULL,
  definition jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (template_id, version)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS performance_targets (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  parameter_id uuid NOT NULL REFERENCES parameters(id),
  squad_id uuid REFERENCES squads(id),
  sport_id uuid REFERENCES sports(id),
  season_id uuid REFERENCES seasons(id),
  target_value numeric(12, 4),
  min_value numeric(12, 4),
  max_value numeric(12, 4),
  comparison text NOT NULL DEFAULT 'gte',
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS performance_targets_tenant_idx ON performance_targets (tenant_id, parameter_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS assessments (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  player_id uuid NOT NULL REFERENCES players(id),
  squad_id uuid REFERENCES squads(id),
  template_id uuid NOT NULL REFERENCES templates(id),
  template_version_id uuid NOT NULL REFERENCES template_versions(id),
  kind text NOT NULL,
  notes text,
  recorded_by uuid REFERENCES users(id),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  total_score numeric(12, 4),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS assessments_player_idx ON assessments (tenant_id, player_id, recorded_at);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS assessment_values (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  assessment_id uuid NOT NULL REFERENCES assessments(id),
  parameter_id uuid NOT NULL REFERENCES parameters(id),
  parameter_version_id uuid NOT NULL REFERENCES parameter_versions(id),
  numeric_value numeric(12, 4),
  text_value text,
  boolean_value boolean,
  option_item_id uuid REFERENCES option_items(id),
  score numeric(12, 4),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (assessment_id, parameter_id)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS match_performance_events (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  fixture_id uuid NOT NULL REFERENCES fixtures(id),
  player_id uuid NOT NULL REFERENCES players(id),
  parameter_id uuid REFERENCES parameters(id),
  parameter_version_id uuid REFERENCES parameter_versions(id),
  event_code text,
  period text,
  numeric_value numeric(12, 4),
  score numeric(12, 4),
  event_kind text NOT NULL DEFAULT 'event',
  reverses_event_id uuid,
  recorded_by uuid REFERENCES users(id),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS match_performance_events_fixture_idx ON match_performance_events (tenant_id, fixture_id, recorded_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS match_performance_events_player_idx ON match_performance_events (tenant_id, player_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS match_recorders (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  fixture_id uuid NOT NULL REFERENCES fixtures(id),
  user_id uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (fixture_id, user_id)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS player_availability (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  player_id uuid NOT NULL REFERENCES players(id),
  status text NOT NULL,
  effective_on date NOT NULL,
  notes text,
  recorded_by uuid REFERENCES users(id),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS player_availability_player_idx ON player_availability (tenant_id, player_id, effective_on);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS injury_updates (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  injury_id uuid NOT NULL REFERENCES injuries(id),
  player_id uuid NOT NULL REFERENCES players(id),
  status text,
  notes text,
  recorded_by uuid REFERENCES users(id),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS injury_updates_injury_idx ON injury_updates (tenant_id, injury_id, recorded_at);
--> statement-breakpoint
INSERT INTO permissions (id, key, module, action)
SELECT gen_random_uuid(), 'performance.view', 'performance', 'view'
WHERE NOT EXISTS (SELECT 1 FROM permissions WHERE key = 'performance.view');
--> statement-breakpoint
INSERT INTO permissions (id, key, module, action)
SELECT gen_random_uuid(), 'performance.create', 'performance', 'create'
WHERE NOT EXISTS (SELECT 1 FROM permissions WHERE key = 'performance.create');
--> statement-breakpoint
INSERT INTO permissions (id, key, module, action)
SELECT gen_random_uuid(), 'performance.edit', 'performance', 'edit'
WHERE NOT EXISTS (SELECT 1 FROM permissions WHERE key = 'performance.edit');
--> statement-breakpoint
INSERT INTO permissions (id, key, module, action)
SELECT gen_random_uuid(), 'performance.delete', 'performance', 'delete'
WHERE NOT EXISTS (SELECT 1 FROM permissions WHERE key = 'performance.delete');
--> statement-breakpoint
INSERT INTO permissions (id, key, module, action)
SELECT gen_random_uuid(), 'performance.administer', 'performance', 'administer'
WHERE NOT EXISTS (SELECT 1 FROM permissions WHERE key = 'performance.administer');
--> statement-breakpoint
INSERT INTO role_permissions (tenant_id, role_id, permission_id)
SELECT DISTINCT rp.tenant_id, rp.role_id, perf.id
FROM role_permissions rp
INNER JOIN permissions src ON src.id = rp.permission_id AND src.key IN ('players.view', 'training.view', 'dashboard.view', 'fixtures.view')
INNER JOIN permissions perf ON perf.key = 'performance.view'
WHERE NOT EXISTS (
  SELECT 1 FROM role_permissions existing
  WHERE existing.tenant_id = rp.tenant_id AND existing.role_id = rp.role_id AND existing.permission_id = perf.id
);
--> statement-breakpoint
INSERT INTO role_permissions (tenant_id, role_id, permission_id)
SELECT DISTINCT rp.tenant_id, rp.role_id, perf.id
FROM role_permissions rp
INNER JOIN permissions src ON src.id = rp.permission_id AND src.key IN ('training.edit', 'fixtures.edit', 'players.edit')
INNER JOIN permissions perf ON perf.key = 'performance.create'
WHERE NOT EXISTS (
  SELECT 1 FROM role_permissions existing
  WHERE existing.tenant_id = rp.tenant_id AND existing.role_id = rp.role_id AND existing.permission_id = perf.id
);
--> statement-breakpoint
INSERT INTO role_permissions (tenant_id, role_id, permission_id)
SELECT DISTINCT rp.tenant_id, rp.role_id, perf.id
FROM role_permissions rp
INNER JOIN permissions src ON src.id = rp.permission_id AND src.key IN ('training.edit', 'fixtures.edit')
INNER JOIN permissions perf ON perf.key = 'performance.edit'
WHERE NOT EXISTS (
  SELECT 1 FROM role_permissions existing
  WHERE existing.tenant_id = rp.tenant_id AND existing.role_id = rp.role_id AND existing.permission_id = perf.id
);
--> statement-breakpoint
INSERT INTO role_permissions (tenant_id, role_id, permission_id)
SELECT DISTINCT rp.tenant_id, rp.role_id, perf.id
FROM role_permissions rp
INNER JOIN permissions src ON src.id = rp.permission_id AND src.key IN ('training.delete', 'fixtures.delete')
INNER JOIN permissions perf ON perf.key = 'performance.delete'
WHERE NOT EXISTS (
  SELECT 1 FROM role_permissions existing
  WHERE existing.tenant_id = rp.tenant_id AND existing.role_id = rp.role_id AND existing.permission_id = perf.id
);
--> statement-breakpoint
INSERT INTO role_permissions (tenant_id, role_id, permission_id)
SELECT DISTINCT rp.tenant_id, rp.role_id, perf.id
FROM role_permissions rp
INNER JOIN permissions src ON src.id = rp.permission_id AND src.key IN ('config.administer', 'config.edit')
INNER JOIN permissions perf ON perf.key = 'performance.administer'
WHERE NOT EXISTS (
  SELECT 1 FROM role_permissions existing
  WHERE existing.tenant_id = rp.tenant_id AND existing.role_id = rp.role_id AND existing.permission_id = perf.id
);
--> statement-breakpoint
INSERT INTO membership_permissions (tenant_id, membership_id, permission_id)
SELECT DISTINCT mp.tenant_id, mp.membership_id, perf.id
FROM membership_permissions mp
INNER JOIN permissions src ON src.id = mp.permission_id AND src.key IN ('players.view', 'training.view', 'dashboard.view', 'fixtures.view')
INNER JOIN permissions perf ON perf.key = 'performance.view'
WHERE NOT EXISTS (
  SELECT 1 FROM membership_permissions existing
  WHERE existing.tenant_id = mp.tenant_id AND existing.membership_id = mp.membership_id AND existing.permission_id = perf.id
);
--> statement-breakpoint
INSERT INTO membership_permissions (tenant_id, membership_id, permission_id)
SELECT DISTINCT mp.tenant_id, mp.membership_id, perf.id
FROM membership_permissions mp
INNER JOIN permissions src ON src.id = mp.permission_id AND src.key IN ('training.edit', 'fixtures.edit', 'players.edit')
INNER JOIN permissions perf ON perf.key = 'performance.create'
WHERE NOT EXISTS (
  SELECT 1 FROM membership_permissions existing
  WHERE existing.tenant_id = mp.tenant_id AND existing.membership_id = mp.membership_id AND existing.permission_id = perf.id
);
--> statement-breakpoint
INSERT INTO membership_permissions (tenant_id, membership_id, permission_id)
SELECT DISTINCT mp.tenant_id, mp.membership_id, perf.id
FROM membership_permissions mp
INNER JOIN permissions src ON src.id = mp.permission_id AND src.key IN ('training.edit', 'fixtures.edit')
INNER JOIN permissions perf ON perf.key = 'performance.edit'
WHERE NOT EXISTS (
  SELECT 1 FROM membership_permissions existing
  WHERE existing.tenant_id = mp.tenant_id AND existing.membership_id = mp.membership_id AND existing.permission_id = perf.id
);
--> statement-breakpoint
INSERT INTO membership_permissions (tenant_id, membership_id, permission_id)
SELECT DISTINCT mp.tenant_id, mp.membership_id, perf.id
FROM membership_permissions mp
INNER JOIN permissions src ON src.id = mp.permission_id AND src.key IN ('training.delete', 'fixtures.delete')
INNER JOIN permissions perf ON perf.key = 'performance.delete'
WHERE NOT EXISTS (
  SELECT 1 FROM membership_permissions existing
  WHERE existing.tenant_id = mp.tenant_id AND existing.membership_id = mp.membership_id AND existing.permission_id = perf.id
);
--> statement-breakpoint
INSERT INTO membership_permissions (tenant_id, membership_id, permission_id)
SELECT DISTINCT mp.tenant_id, mp.membership_id, perf.id
FROM membership_permissions mp
INNER JOIN permissions src ON src.id = mp.permission_id AND src.key IN ('config.administer', 'config.edit')
INNER JOIN permissions perf ON perf.key = 'performance.administer'
WHERE NOT EXISTS (
  SELECT 1 FROM membership_permissions existing
  WHERE existing.tenant_id = mp.tenant_id AND existing.membership_id = mp.membership_id AND existing.permission_id = perf.id
);

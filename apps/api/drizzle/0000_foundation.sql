CREATE TABLE tenants (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE tenant_settings (
  tenant_id uuid PRIMARY KEY REFERENCES tenants(id),
  locale text NOT NULL DEFAULT 'en-LK',
  time_zone text NOT NULL DEFAULT 'Asia/Colombo',
  base_currency char(3) NOT NULL DEFAULT 'LKR',
  financial_year_start_month integer NOT NULL DEFAULT 1,
  legal_name text,
  email text,
  mobile text,
  address_line1 text,
  city text,
  country text,
  logo_data text,
  sport_mode text NOT NULL DEFAULT 'rugby',
  sms_sender_id text,
  email_from text,
  sms_api_url text,
  document_templates jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE users (
  id uuid PRIMARY KEY,
  email text NOT NULL,
  email_normalized text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  display_name text NOT NULL,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE sessions (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id),
  refresh_token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  user_agent text,
  ip text,
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX sessions_user_id_idx ON sessions(user_id);
--> statement-breakpoint
CREATE TABLE platform_admins (
  id uuid PRIMARY KEY,
  email text NOT NULL,
  email_normalized text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  display_name text NOT NULL,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE platform_sessions (
  id uuid PRIMARY KEY,
  admin_id uuid NOT NULL REFERENCES platform_admins(id),
  refresh_token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  user_agent text,
  ip text,
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX platform_sessions_admin_id_idx ON platform_sessions(admin_id);
--> statement-breakpoint
CREATE TABLE password_reset_tokens (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id),
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX password_reset_tokens_user_id_idx ON password_reset_tokens(user_id);
--> statement-breakpoint
CREATE TABLE permissions (
  id uuid PRIMARY KEY,
  key text NOT NULL UNIQUE,
  module text NOT NULL,
  action text NOT NULL
);
--> statement-breakpoint
CREATE TABLE roles (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  key text NOT NULL,
  name text NOT NULL,
  is_system boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, key)
);
--> statement-breakpoint
CREATE TABLE role_permissions (
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  role_id uuid NOT NULL REFERENCES roles(id),
  permission_id uuid NOT NULL REFERENCES permissions(id),
  PRIMARY KEY (tenant_id, role_id, permission_id)
);
--> statement-breakpoint
CREATE TABLE memberships (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  user_id uuid NOT NULL REFERENCES users(id),
  role_id uuid NOT NULL REFERENCES roles(id),
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, user_id)
);
--> statement-breakpoint
CREATE INDEX memberships_user_id_idx ON memberships(user_id);
--> statement-breakpoint
CREATE TABLE membership_permissions (
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  membership_id uuid NOT NULL REFERENCES memberships(id),
  permission_id uuid NOT NULL REFERENCES permissions(id),
  PRIMARY KEY (tenant_id, membership_id, permission_id)
);
--> statement-breakpoint
CREATE TABLE audit_events (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  actor_user_id uuid REFERENCES users(id),
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text NOT NULL,
  correlation_id text NOT NULL,
  entity_label text,
  before_value jsonb,
  after_value jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX audit_events_tenant_created_idx ON audit_events(tenant_id, created_at);
--> statement-breakpoint
CREATE TABLE age_groups (
  id uuid PRIMARY KEY, tenant_id uuid NOT NULL REFERENCES tenants(id), code text NOT NULL, name text NOT NULL,
  status text NOT NULL DEFAULT 'active', search_text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);
--> statement-breakpoint
CREATE TABLE player_positions (
  id uuid PRIMARY KEY, tenant_id uuid NOT NULL REFERENCES tenants(id), code text NOT NULL, name text NOT NULL,
  status text NOT NULL DEFAULT 'active', search_text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);
--> statement-breakpoint
CREATE TABLE competitions (
  id uuid PRIMARY KEY, tenant_id uuid NOT NULL REFERENCES tenants(id), code text NOT NULL, name text NOT NULL,
  status text NOT NULL DEFAULT 'active', search_text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);
--> statement-breakpoint
CREATE TABLE venues (
  id uuid PRIMARY KEY, tenant_id uuid NOT NULL REFERENCES tenants(id), code text NOT NULL, name text NOT NULL,
  status text NOT NULL DEFAULT 'active', search_text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);
--> statement-breakpoint
CREATE TABLE opposition_teams (
  id uuid PRIMARY KEY, tenant_id uuid NOT NULL REFERENCES tenants(id), code text NOT NULL, name text NOT NULL,
  status text NOT NULL DEFAULT 'active', search_text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);
--> statement-breakpoint
CREATE TABLE staff_roles (
  id uuid PRIMARY KEY, tenant_id uuid NOT NULL REFERENCES tenants(id), code text NOT NULL, name text NOT NULL,
  status text NOT NULL DEFAULT 'active', search_text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);
--> statement-breakpoint
CREATE TABLE injury_types (
  id uuid PRIMARY KEY, tenant_id uuid NOT NULL REFERENCES tenants(id), code text NOT NULL, name text NOT NULL,
  status text NOT NULL DEFAULT 'active', search_text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);
--> statement-breakpoint
CREATE TABLE income_categories (
  id uuid PRIMARY KEY, tenant_id uuid NOT NULL REFERENCES tenants(id), code text NOT NULL, name text NOT NULL,
  status text NOT NULL DEFAULT 'active', search_text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);
--> statement-breakpoint
CREATE TABLE expense_categories (
  id uuid PRIMARY KEY, tenant_id uuid NOT NULL REFERENCES tenants(id), code text NOT NULL, name text NOT NULL,
  status text NOT NULL DEFAULT 'active', search_text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);
--> statement-breakpoint
CREATE TABLE payment_methods (
  id uuid PRIMARY KEY, tenant_id uuid NOT NULL REFERENCES tenants(id), code text NOT NULL, name text NOT NULL,
  status text NOT NULL DEFAULT 'active', search_text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);
--> statement-breakpoint
CREATE TABLE seasons (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  code text NOT NULL,
  name text NOT NULL,
  start_date date NOT NULL,
  end_date date NOT NULL,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);
--> statement-breakpoint
CREATE TABLE membership_plans (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  code text NOT NULL,
  name text NOT NULL,
  fee numeric(12,2) NOT NULL,
  billing_cycle text NOT NULL,
  grace_days integer NOT NULL DEFAULT 7,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);
--> statement-breakpoint
CREATE TABLE document_sequences (
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  kind text NOT NULL,
  next_value integer NOT NULL DEFAULT 1,
  UNIQUE (tenant_id, kind)
);
--> statement-breakpoint
CREATE TABLE squads (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  code text NOT NULL,
  name text NOT NULL,
  age_group_id uuid REFERENCES age_groups(id),
  season_id uuid REFERENCES seasons(id),
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX squads_tenant_idx ON squads(tenant_id);
--> statement-breakpoint
CREATE TABLE players (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  code text NOT NULL,
  first_name text NOT NULL,
  last_name text NOT NULL,
  date_of_birth date,
  position_id uuid REFERENCES player_positions(id),
  squad_id uuid REFERENCES squads(id),
  height_cm integer,
  weight_kg numeric(6,2),
  medical_notes text,
  guardian_name text,
  guardian_phone text,
  guardian_email text,
  family_members jsonb NOT NULL DEFAULT '[]'::jsonb,
  phone text,
  email text,
  photo_data text,
  documents jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'active',
  search_text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX players_tenant_search_idx ON players(tenant_id, search_text);
--> statement-breakpoint
CREATE TABLE staff (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  code text NOT NULL,
  first_name text NOT NULL,
  last_name text NOT NULL,
  staff_role_id uuid REFERENCES staff_roles(id),
  phone text,
  email text,
  documents jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'active',
  search_text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX staff_tenant_search_idx ON staff(tenant_id, search_text);
--> statement-breakpoint
CREATE TABLE staff_squads (
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  staff_id uuid NOT NULL REFERENCES staff(id),
  squad_id uuid NOT NULL REFERENCES squads(id),
  PRIMARY KEY (staff_id, squad_id)
);
--> statement-breakpoint
CREATE TABLE fixtures (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  season_id uuid REFERENCES seasons(id),
  competition_id uuid REFERENCES competitions(id),
  squad_id uuid REFERENCES squads(id),
  opponent_id uuid REFERENCES opposition_teams(id),
  venue_id uuid REFERENCES venues(id),
  home_away text NOT NULL DEFAULT 'home',
  kickoff_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'scheduled',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX fixtures_tenant_kickoff_idx ON fixtures(tenant_id, kickoff_at);
--> statement-breakpoint
CREATE TABLE match_results (
  fixture_id uuid PRIMARY KEY REFERENCES fixtures(id),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  home_score integer NOT NULL DEFAULT 0,
  away_score integer NOT NULL DEFAULT 0,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE match_squad (
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  fixture_id uuid NOT NULL REFERENCES fixtures(id),
  player_id uuid NOT NULL REFERENCES players(id),
  PRIMARY KEY (fixture_id, player_id)
);
--> statement-breakpoint
CREATE TABLE match_events (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  fixture_id uuid NOT NULL REFERENCES fixtures(id),
  player_id uuid NOT NULL REFERENCES players(id),
  tries integer NOT NULL DEFAULT 0,
  conversions integer NOT NULL DEFAULT 0,
  penalties integer NOT NULL DEFAULT 0,
  drop_goals integer NOT NULL DEFAULT 0,
  yellow_cards integer NOT NULL DEFAULT 0,
  red_cards integer NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE training_sessions (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  squad_id uuid NOT NULL REFERENCES squads(id),
  venue_id uuid REFERENCES venues(id),
  starts_at timestamptz NOT NULL,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX training_sessions_tenant_starts_idx ON training_sessions(tenant_id, starts_at);
--> statement-breakpoint
CREATE TABLE training_attendance (
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  session_id uuid NOT NULL REFERENCES training_sessions(id),
  player_id uuid NOT NULL REFERENCES players(id),
  status text NOT NULL DEFAULT 'present',
  PRIMARY KEY (session_id, player_id)
);
--> statement-breakpoint
CREATE TABLE injuries (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  player_id uuid NOT NULL REFERENCES players(id),
  injury_type_id uuid REFERENCES injury_types(id),
  occurred_on date NOT NULL,
  severity text NOT NULL DEFAULT 'minor',
  expected_return_on date,
  notes text,
  status text NOT NULL DEFAULT 'open',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX injuries_tenant_status_idx ON injuries(tenant_id, status);
--> statement-breakpoint
CREATE TABLE members (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  code text NOT NULL,
  first_name text NOT NULL,
  last_name text NOT NULL,
  email text,
  phone text,
  address text,
  designation text,
  company text,
  batch_year integer,
  photo_data text,
  joined_on date,
  email_opt_in boolean NOT NULL DEFAULT true,
  sms_opt_in boolean NOT NULL DEFAULT true,
  status text NOT NULL DEFAULT 'active',
  search_text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);
--> statement-breakpoint
CREATE INDEX members_tenant_search_idx ON members(tenant_id, search_text);
--> statement-breakpoint
CREATE TABLE subscriptions (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  member_id uuid NOT NULL REFERENCES members(id),
  plan_id uuid NOT NULL REFERENCES membership_plans(id),
  start_date date NOT NULL,
  end_date date NOT NULL,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX subscriptions_tenant_member_idx ON subscriptions(tenant_id, member_id);
--> statement-breakpoint
CREATE TABLE subscription_dues (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  member_id uuid NOT NULL REFERENCES members(id),
  subscription_id uuid NOT NULL REFERENCES subscriptions(id),
  amount numeric(12,2) NOT NULL,
  due_date date NOT NULL,
  status text NOT NULL DEFAULT 'unpaid',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX subscription_dues_tenant_status_idx ON subscription_dues(tenant_id, status);
--> statement-breakpoint
CREATE TABLE income (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  receipt_number text NOT NULL,
  category_id uuid NOT NULL REFERENCES income_categories(id),
  source text NOT NULL,
  member_id uuid REFERENCES members(id),
  player_id uuid REFERENCES players(id),
  amount numeric(12,2) NOT NULL,
  received_on date NOT NULL,
  payment_method_id uuid REFERENCES payment_methods(id),
  notes text,
  attachment_name text,
  attachment_data text,
  status text NOT NULL DEFAULT 'posted',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, receipt_number)
);
--> statement-breakpoint
CREATE INDEX income_tenant_received_idx ON income(tenant_id, received_on);
--> statement-breakpoint
CREATE TABLE subscription_payments (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  member_id uuid NOT NULL REFERENCES members(id),
  due_id uuid NOT NULL REFERENCES subscription_dues(id),
  amount numeric(12,2) NOT NULL,
  paid_on date NOT NULL,
  payment_method_id uuid REFERENCES payment_methods(id),
  income_id uuid REFERENCES income(id),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE expenses (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  voucher_number text NOT NULL,
  category_id uuid NOT NULL REFERENCES expense_categories(id),
  payee text NOT NULL,
  squad_id uuid REFERENCES squads(id),
  fixture_id uuid REFERENCES fixtures(id),
  player_id uuid REFERENCES players(id),
  staff_id uuid REFERENCES staff(id),
  amount numeric(12,2) NOT NULL,
  incurred_on date NOT NULL,
  payment_method_id uuid REFERENCES payment_methods(id),
  notes text,
  attachment_name text,
  attachment_data text,
  status text NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, voucher_number)
);
--> statement-breakpoint
CREATE INDEX expenses_tenant_status_idx ON expenses(tenant_id, status);
--> statement-breakpoint
CREATE TABLE notification_templates (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  name text NOT NULL,
  channel text NOT NULL,
  subject text,
  body text NOT NULL,
  trigger_key text,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE notification_outbox (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  channel text NOT NULL,
  recipient text NOT NULL,
  subject text,
  body text NOT NULL,
  template_id uuid REFERENCES notification_templates(id),
  payload jsonb,
  status text NOT NULL DEFAULT 'queued',
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  available_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX notification_outbox_status_available_idx ON notification_outbox(status, available_at);
--> statement-breakpoint
CREATE TABLE notification_log (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  outbox_id uuid REFERENCES notification_outbox(id),
  channel text NOT NULL,
  recipient text NOT NULL,
  subject text,
  body text NOT NULL,
  status text NOT NULL,
  provider_response text,
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX notification_log_tenant_created_idx ON notification_log(tenant_id, created_at);
--> statement-breakpoint
CREATE TABLE member_contact_preferences (
  member_id uuid PRIMARY KEY REFERENCES members(id),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  email_opt_in boolean NOT NULL DEFAULT true,
  sms_opt_in boolean NOT NULL DEFAULT true
);

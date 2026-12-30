CREATE OR REPLACE FUNCTION sync_lock_tenant()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  locked_tenant uuid;
BEGIN
  locked_tenant := COALESCE(NEW.tenant_id, OLD.tenant_id);
  PERFORM pg_advisory_xact_lock(hashtextextended(locked_tenant::text, 360360));
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION sync_lock_tenant_touch()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  locked_tenant uuid;
BEGIN
  locked_tenant := COALESCE(NEW.tenant_id, OLD.tenant_id);
  PERFORM pg_advisory_xact_lock(hashtextextended(locked_tenant::text, 360360));
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  NEW.updated_at := GREATEST(COALESCE(NEW.updated_at, clock_timestamp()), clock_timestamp());
  RETURN NEW;
END;
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS sports_sync_lock ON sports;
--> statement-breakpoint
CREATE TRIGGER sports_sync_lock BEFORE INSERT OR UPDATE OR DELETE ON sports FOR EACH ROW EXECUTE FUNCTION sync_lock_tenant_touch();
--> statement-breakpoint
DROP TRIGGER IF EXISTS measurement_units_sync_lock ON measurement_units;
--> statement-breakpoint
CREATE TRIGGER measurement_units_sync_lock BEFORE INSERT OR UPDATE OR DELETE ON measurement_units FOR EACH ROW EXECUTE FUNCTION sync_lock_tenant_touch();
--> statement-breakpoint
DROP TRIGGER IF EXISTS option_sets_sync_lock ON option_sets;
--> statement-breakpoint
CREATE TRIGGER option_sets_sync_lock BEFORE INSERT OR UPDATE OR DELETE ON option_sets FOR EACH ROW EXECUTE FUNCTION sync_lock_tenant_touch();
--> statement-breakpoint
DROP TRIGGER IF EXISTS option_items_sync_lock ON option_items;
--> statement-breakpoint
CREATE TRIGGER option_items_sync_lock BEFORE INSERT OR UPDATE OR DELETE ON option_items FOR EACH ROW EXECUTE FUNCTION sync_lock_tenant_touch();
--> statement-breakpoint
DROP TRIGGER IF EXISTS parameters_sync_lock ON parameters;
--> statement-breakpoint
CREATE TRIGGER parameters_sync_lock BEFORE INSERT OR UPDATE OR DELETE ON parameters FOR EACH ROW EXECUTE FUNCTION sync_lock_tenant_touch();
--> statement-breakpoint
DROP TRIGGER IF EXISTS parameter_versions_sync_lock ON parameter_versions;
--> statement-breakpoint
CREATE TRIGGER parameter_versions_sync_lock BEFORE INSERT OR UPDATE OR DELETE ON parameter_versions FOR EACH ROW EXECUTE FUNCTION sync_lock_tenant();
--> statement-breakpoint
DROP TRIGGER IF EXISTS templates_sync_lock ON templates;
--> statement-breakpoint
CREATE TRIGGER templates_sync_lock BEFORE INSERT OR UPDATE OR DELETE ON templates FOR EACH ROW EXECUTE FUNCTION sync_lock_tenant_touch();
--> statement-breakpoint
DROP TRIGGER IF EXISTS template_versions_sync_lock ON template_versions;
--> statement-breakpoint
CREATE TRIGGER template_versions_sync_lock BEFORE INSERT OR UPDATE OR DELETE ON template_versions FOR EACH ROW EXECUTE FUNCTION sync_lock_tenant();
--> statement-breakpoint
DROP TRIGGER IF EXISTS player_positions_sync_lock ON player_positions;
--> statement-breakpoint
CREATE TRIGGER player_positions_sync_lock BEFORE INSERT OR UPDATE OR DELETE ON player_positions FOR EACH ROW EXECUTE FUNCTION sync_lock_tenant_touch();
--> statement-breakpoint
DROP TRIGGER IF EXISTS age_groups_sync_lock ON age_groups;
--> statement-breakpoint
CREATE TRIGGER age_groups_sync_lock BEFORE INSERT OR UPDATE OR DELETE ON age_groups FOR EACH ROW EXECUTE FUNCTION sync_lock_tenant_touch();
--> statement-breakpoint
DROP TRIGGER IF EXISTS venues_sync_lock ON venues;
--> statement-breakpoint
CREATE TRIGGER venues_sync_lock BEFORE INSERT OR UPDATE OR DELETE ON venues FOR EACH ROW EXECUTE FUNCTION sync_lock_tenant_touch();
--> statement-breakpoint
DROP TRIGGER IF EXISTS players_sync_lock ON players;
--> statement-breakpoint
CREATE TRIGGER players_sync_lock BEFORE INSERT OR UPDATE OR DELETE ON players FOR EACH ROW EXECUTE FUNCTION sync_lock_tenant_touch();
--> statement-breakpoint
DROP TRIGGER IF EXISTS training_sessions_sync_lock ON training_sessions;
--> statement-breakpoint
CREATE TRIGGER training_sessions_sync_lock BEFORE INSERT OR UPDATE OR DELETE ON training_sessions FOR EACH ROW EXECUTE FUNCTION sync_lock_tenant_touch();
--> statement-breakpoint
DROP TRIGGER IF EXISTS training_attendance_sync_lock ON training_attendance;
--> statement-breakpoint
CREATE TRIGGER training_attendance_sync_lock BEFORE INSERT OR UPDATE OR DELETE ON training_attendance FOR EACH ROW EXECUTE FUNCTION sync_lock_tenant_touch();
--> statement-breakpoint
DROP TRIGGER IF EXISTS fixtures_sync_lock ON fixtures;
--> statement-breakpoint
CREATE TRIGGER fixtures_sync_lock BEFORE INSERT OR UPDATE OR DELETE ON fixtures FOR EACH ROW EXECUTE FUNCTION sync_lock_tenant_touch();
--> statement-breakpoint
DROP TRIGGER IF EXISTS match_squad_sync_lock ON match_squad;
--> statement-breakpoint
CREATE TRIGGER match_squad_sync_lock BEFORE INSERT OR UPDATE OR DELETE ON match_squad FOR EACH ROW EXECUTE FUNCTION sync_lock_tenant_touch();
--> statement-breakpoint
DROP TRIGGER IF EXISTS player_availability_sync_lock ON player_availability;
--> statement-breakpoint
CREATE TRIGGER player_availability_sync_lock BEFORE INSERT OR UPDATE OR DELETE ON player_availability FOR EACH ROW EXECUTE FUNCTION sync_lock_tenant_touch();
--> statement-breakpoint
DROP TRIGGER IF EXISTS injuries_sync_lock ON injuries;
--> statement-breakpoint
CREATE TRIGGER injuries_sync_lock BEFORE INSERT OR UPDATE OR DELETE ON injuries FOR EACH ROW EXECUTE FUNCTION sync_lock_tenant_touch();
--> statement-breakpoint
INSERT INTO option_sets (id, tenant_id, code, name, status, created_at, updated_at)
SELECT gen_random_uuid(), tenants.id, defaults.code, defaults.name, 'active', now(), now()
FROM tenants
CROSS JOIN (
  VALUES
    ('attendance_status', 'Attendance'),
    ('availability_status', 'Availability'),
    ('injury_status', 'Injury')
) AS defaults(code, name)
WHERE NOT EXISTS (
  SELECT 1 FROM option_sets existing
  WHERE existing.tenant_id = tenants.id AND existing.code = defaults.code
);
--> statement-breakpoint
INSERT INTO option_items (id, tenant_id, option_set_id, code, label, sort_order, status, created_at, updated_at)
SELECT gen_random_uuid(), option_sets.tenant_id, option_sets.id, items.code, items.label, items.sort_order, 'active', now(), now()
FROM option_sets
JOIN (
  VALUES
    ('attendance_status', 'present', 'Present', 0),
    ('attendance_status', 'absent', 'Absent', 1),
    ('attendance_status', 'excused', 'Excused', 2),
    ('availability_status', 'available', 'Available', 0),
    ('availability_status', 'unavailable', 'Unavailable', 1),
    ('availability_status', 'injured', 'Injured', 2),
    ('injury_status', 'open', 'Open', 0),
    ('injury_status', 'cleared', 'Cleared', 1)
) AS items(set_code, code, label, sort_order)
  ON items.set_code = option_sets.code
WHERE NOT EXISTS (
  SELECT 1 FROM option_items existing
  WHERE existing.option_set_id = option_sets.id
);

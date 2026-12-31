-- A club runs the one sport chosen in its settings. Every club gets a row for it that other records can point to.
INSERT INTO sports (id, tenant_id, code, name, status, search_text)
SELECT gen_random_uuid(), tenant_id, sport_mode, initcap(sport_mode), 'active', sport_mode
FROM tenant_settings
ON CONFLICT (tenant_id, code) DO UPDATE SET status = 'active';
--> statement-breakpoint
UPDATE squads
SET sport_id = sports.id, updated_at = now()
FROM tenant_settings
JOIN sports ON sports.tenant_id = tenant_settings.tenant_id AND sports.code = tenant_settings.sport_mode
WHERE squads.tenant_id = tenant_settings.tenant_id AND squads.sport_id IS DISTINCT FROM sports.id;
--> statement-breakpoint
-- Configuration linked to another sport is kept as it is and hidden, so it returns if the club switches sport.
UPDATE parameters
SET sport_id = sports.id, updated_at = now()
FROM tenant_settings
JOIN sports ON sports.tenant_id = tenant_settings.tenant_id AND sports.code = tenant_settings.sport_mode
WHERE parameters.tenant_id = tenant_settings.tenant_id AND parameters.sport_id IS NULL;
--> statement-breakpoint
UPDATE templates
SET sport_id = sports.id, updated_at = now()
FROM tenant_settings
JOIN sports ON sports.tenant_id = tenant_settings.tenant_id AND sports.code = tenant_settings.sport_mode
WHERE templates.tenant_id = tenant_settings.tenant_id AND templates.sport_id IS NULL;
--> statement-breakpoint
UPDATE performance_targets
SET sport_id = sports.id, updated_at = now()
FROM tenant_settings
JOIN sports ON sports.tenant_id = tenant_settings.tenant_id AND sports.code = tenant_settings.sport_mode
WHERE performance_targets.tenant_id = tenant_settings.tenant_id AND performance_targets.sport_id IS NULL;

ALTER TABLE staff ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES users(id);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS staff_tenant_user_id_uidx ON staff (tenant_id, user_id) WHERE user_id IS NOT NULL;
--> statement-breakpoint
ALTER TABLE memberships ADD COLUMN IF NOT EXISTS squad_scope text NOT NULL DEFAULT 'all';
--> statement-breakpoint
ALTER TABLE memberships DROP CONSTRAINT IF EXISTS memberships_squad_scope_check;
--> statement-breakpoint
ALTER TABLE memberships ADD CONSTRAINT memberships_squad_scope_check CHECK (squad_scope IN ('all', 'assigned'));
--> statement-breakpoint
INSERT INTO permissions (id, key, module, action)
SELECT gen_random_uuid(), 'medical.view', 'medical', 'view'
WHERE NOT EXISTS (SELECT 1 FROM permissions WHERE key = 'medical.view');
--> statement-breakpoint
INSERT INTO permissions (id, key, module, action)
SELECT gen_random_uuid(), 'medical.edit', 'medical', 'edit'
WHERE NOT EXISTS (SELECT 1 FROM permissions WHERE key = 'medical.edit');
--> statement-breakpoint
INSERT INTO role_permissions (tenant_id, role_id, permission_id)
SELECT DISTINCT rp.tenant_id, rp.role_id, med.id
FROM role_permissions rp
INNER JOIN permissions src ON src.id = rp.permission_id AND src.key IN ('players.view', 'injuries.view')
INNER JOIN permissions med ON med.key = 'medical.view'
WHERE NOT EXISTS (
  SELECT 1
  FROM role_permissions existing
  WHERE existing.tenant_id = rp.tenant_id
    AND existing.role_id = rp.role_id
    AND existing.permission_id = med.id
);
--> statement-breakpoint
INSERT INTO role_permissions (tenant_id, role_id, permission_id)
SELECT DISTINCT rp.tenant_id, rp.role_id, med.id
FROM role_permissions rp
INNER JOIN permissions src ON src.id = rp.permission_id AND src.key IN ('players.edit', 'injuries.create', 'injuries.edit')
INNER JOIN permissions med ON med.key = 'medical.edit'
WHERE NOT EXISTS (
  SELECT 1
  FROM role_permissions existing
  WHERE existing.tenant_id = rp.tenant_id
    AND existing.role_id = rp.role_id
    AND existing.permission_id = med.id
);
--> statement-breakpoint
INSERT INTO membership_permissions (tenant_id, membership_id, permission_id)
SELECT DISTINCT mp.tenant_id, mp.membership_id, med.id
FROM membership_permissions mp
INNER JOIN permissions src ON src.id = mp.permission_id AND src.key IN ('players.view', 'injuries.view')
INNER JOIN permissions med ON med.key = 'medical.view'
WHERE NOT EXISTS (
  SELECT 1
  FROM membership_permissions existing
  WHERE existing.tenant_id = mp.tenant_id
    AND existing.membership_id = mp.membership_id
    AND existing.permission_id = med.id
);
--> statement-breakpoint
INSERT INTO membership_permissions (tenant_id, membership_id, permission_id)
SELECT DISTINCT mp.tenant_id, mp.membership_id, med.id
FROM membership_permissions mp
INNER JOIN permissions src ON src.id = mp.permission_id AND src.key IN ('players.edit', 'injuries.create', 'injuries.edit')
INNER JOIN permissions med ON med.key = 'medical.edit'
WHERE NOT EXISTS (
  SELECT 1
  FROM membership_permissions existing
  WHERE existing.tenant_id = mp.tenant_id
    AND existing.membership_id = mp.membership_id
    AND existing.permission_id = med.id
);

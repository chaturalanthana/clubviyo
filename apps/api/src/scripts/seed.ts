import argon2 from 'argon2';
import { eq } from 'drizzle-orm';
import { getDb } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import { memberships } from '../db/schema/rbac.js';
import { platformAdmins } from '../db/schema/platform.js';
import { tenants } from '../db/schema/tenants.js';
import { users } from '../db/schema/users.js';
import { members } from '../db/schema/members.js';
import { players, squads } from '../db/schema/rugby.js';
import { newId, normalizeEmail } from '../lib/ids.js';
import { provisionTenant } from '../services/provision.js';
import { withTransaction } from '../db/tenant-tx.js';
import { seedPerformanceExamples } from './seed-performance.js';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required');
await runMigrations(url);

const db = getDb();
const platformEmail = 'admin@cluberp.local';
const [existingAdmin] = await db
  .select()
  .from(platformAdmins)
  .where(eq(platformAdmins.emailNormalized, normalizeEmail(platformEmail)))
  .limit(1);
if (!existingAdmin) {
  await db.insert(platformAdmins).values({
    id: newId(),
    email: platformEmail,
    emailNormalized: normalizeEmail(platformEmail),
    passwordHash: await argon2.hash('ClubERP!admin1'),
    displayName: 'Platform Admin',
  });
}

const [existingTenant] = await db.select().from(tenants).where(eq(tenants.slug, 'colombo-rugby')).limit(1);
if (!existingTenant) {
  await withTransaction(async (tx) => {
    const tenantId = newId();
    await tx.insert(tenants).values({ id: tenantId, name: 'Colombo Rugby Club', slug: 'colombo-rugby' });
    const roles = await provisionTenant(tx, tenantId, 'Colombo Rugby Club');
    const userId = newId();
    await tx.insert(users).values({
      id: userId,
      email: 'clubadmin@cluberp.local',
      emailNormalized: normalizeEmail('clubadmin@cluberp.local'),
      passwordHash: await argon2.hash('ClubERP!club1'),
      displayName: 'Club Admin',
      emailVerifiedAt: new Date(),
    });
    await tx.insert(memberships).values({
      id: newId(),
      tenantId,
      userId,
      roleId: roles.admin,
    });
    const squadId = newId();
    await tx.insert(squads).values({
      id: squadId,
      tenantId,
      code: 'SQD-0001',
      name: 'Senior XV',
    });
    await tx.insert(players).values({
      id: newId(),
      tenantId,
      code: 'PLY-0001',
      firstName: 'Nimal',
      lastName: 'Perera',
      squadId,
      jerseyNumber: '10',
      searchText: 'nimal perera',
      guardianName: 'Sunil Perera',
      guardianPhone: '0770000001',
    });
    await seedPerformanceExamples(tx, tenantId);
    await tx.insert(members).values({
      id: newId(),
      tenantId,
      code: 'MEM-0001',
      firstName: 'Asha',
      lastName: 'Fernando',
      email: 'asha@example.com',
      phone: '0770000002',
      searchText: 'asha fernando asha@example.com',
      joinedOn: '2026-01-15',
    });
  });
} else {
  await withTransaction(async (tx) => {
    await seedPerformanceExamples(tx, existingTenant.id);
    const { ensureDefaultStatusOptionSets } = await import('../services/provision.js');
    await ensureDefaultStatusOptionSets(tx, existingTenant.id);
  });
}

console.log('Seed complete.');
console.log('Platform: admin@cluberp.local / ClubERP!admin1');
console.log('Club:     clubadmin@cluberp.local / ClubERP!club1');
process.exit(0);

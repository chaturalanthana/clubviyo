import { NAMED_REGISTRIES } from '@cluberp/shared';
import type { DbTx } from '../db/types.js';
import { namedRegistryTables, membershipPlans, seasons } from '../db/schema/master-data.js';
import { notificationTemplates } from '../db/schema/notifications.js';
import { tenantSettings } from '../db/schema/tenants.js';
import { newId } from '../lib/ids.js';
import { createSystemRoles } from '../repositories/rbac.js';

const DEFAULTS: Record<string, string[]> = {
  'age-groups': ['U12', 'U14', 'U16', 'U18', 'Senior'],
  'player-positions': ['Prop', 'Hooker', 'Lock', 'Flanker', 'Number 8', 'Scrum-half', 'Fly-half', 'Centre', 'Wing', 'Full-back'],
  competitions: ['Club League', 'Friendly'],
  venues: ['Home Ground'],
  'opposition-teams': ['Visitors'],
  'staff-roles': ['Head Coach', 'Assistant Coach', 'Physio', 'Manager'],
  'injury-types': ['Concussion', 'Hamstring', 'Ankle', 'Shoulder'],
  'income-categories': ['Subscriptions', 'Sponsorship', 'Match day', 'Donations'],
  'expense-categories': ['Equipment', 'Travel', 'Medical', 'Grounds', 'Officials'],
  'payment-methods': ['Cash', 'Bank transfer', 'Card'],
};

export async function provisionTenant(tx: DbTx, tenantId: string, name: string) {
  await tx.insert(tenantSettings).values({
    tenantId,
    legalName: name,
    country: 'Sri Lanka',
  });
  const roles = await createSystemRoles(tx, tenantId);

  for (const registry of NAMED_REGISTRIES) {
    const table = namedRegistryTables[registry.key];
    const names = DEFAULTS[registry.key] ?? [];
    let n = 1;
    for (const item of names) {
      await tx.insert(table).values({
        id: newId(),
        tenantId,
        code: `${registry.prefix}-${String(n).padStart(3, '0')}`,
        name: item,
        searchText: item.toLowerCase(),
      });
      n += 1;
    }
  }

  const year = new Date().getUTCFullYear();
  await tx.insert(seasons).values({
    id: newId(),
    tenantId,
    code: `SEA-${year}`,
    name: `${year} Season`,
    startDate: `${year}-01-01`,
    endDate: `${year}-12-31`,
  });

  await tx.insert(membershipPlans).values([
    {
      id: newId(),
      tenantId,
      code: 'PLN-001',
      name: 'Annual membership',
      fee: '12000.00',
      billingCycle: 'annual',
      graceDays: 14,
    },
    {
      id: newId(),
      tenantId,
      code: 'PLN-002',
      name: 'Monthly membership',
      fee: '1500.00',
      billingCycle: 'monthly',
      graceDays: 7,
    },
  ]);

  await tx.insert(notificationTemplates).values([
    {
      id: newId(),
      tenantId,
      name: 'Subscription due',
      channel: 'email',
      subject: 'Membership subscription due',
      body: 'Dear {{name}}, your ClubERP membership subscription is due on {{dueDate}}.',
      triggerKey: 'subscription.due',
    },
    {
      id: newId(),
      tenantId,
      name: 'Payment receipt',
      channel: 'sms',
      body: 'ClubERP: payment of {{amount}} received. Thank you.',
      triggerKey: 'payment.receipt',
    },
    {
      id: newId(),
      tenantId,
      name: 'Fixture reminder',
      channel: 'sms',
      body: 'ClubERP: fixture {{label}} kicks off at {{kickoff}}.',
      triggerKey: 'fixture.reminder',
    },
  ]);

  return roles;
}

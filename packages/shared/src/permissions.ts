export const PermissionAction = {
  view: 'view',
  create: 'create',
  edit: 'edit',
  delete: 'delete',
  approve: 'approve',
  export: 'export',
  administer: 'administer',
} as const;

export type PermissionAction = (typeof PermissionAction)[keyof typeof PermissionAction];

export const PermissionScope = {
  dashboard: 'dashboard',
  players: 'players',
  squads: 'squads',
  staff: 'staff',
  fixtures: 'fixtures',
  training: 'training',
  injuries: 'injuries',
  medical: 'medical',
  performance: 'performance',
  members: 'members',
  income: 'income',
  expenses: 'expenses',
  reports: 'reports',
  notifications: 'notifications',
  users: 'users',
  config: 'config',
  audit_trail: 'audit_trail',
} as const;

export type PermissionScope = (typeof PermissionScope)[keyof typeof PermissionScope];

export type PermissionKey = `${PermissionScope}.${PermissionAction}`;

export type AccessColumnAction = 'view' | 'create' | 'edit' | 'delete' | 'approve' | 'export' | 'administer';

export const ACCESS_MATRIX_COLUMNS: ReadonlyArray<{ action: AccessColumnAction; label: string }> = [
  { action: 'view', label: 'View' },
  { action: 'create', label: 'Create' },
  { action: 'edit', label: 'Edit' },
  { action: 'delete', label: 'Delete' },
  { action: 'approve', label: 'Approve' },
  { action: 'export', label: 'Export' },
  { action: 'administer', label: 'Administer' },
];

export type AccessModuleDefinition = {
  id: string;
  scope: PermissionScope;
  label: string;
  description: string;
  actions: PermissionAction[];
};

export type AccessGroupDefinition = {
  id: string;
  label: string;
  modules: AccessModuleDefinition[];
};

const crud: PermissionAction[] = ['view', 'create', 'edit', 'delete'];
const crudExport: PermissionAction[] = ['view', 'create', 'edit', 'delete', 'export'];

export const ACCESS_GROUPS: AccessGroupDefinition[] = [
  {
    id: 'overview',
    label: 'Overview',
    modules: [
      {
        id: 'dashboard',
        scope: 'dashboard',
        label: 'Dashboard',
        description: 'Club KPIs, fixtures, and attendance',
        actions: ['view'],
      },
    ],
  },
  {
    id: 'rugby',
    label: 'Rugby',
    modules: [
      { id: 'players', scope: 'players', label: 'Players', description: 'Player profiles and history', actions: crudExport },
      { id: 'squads', scope: 'squads', label: 'Squads', description: 'Age-group squads and selections', actions: crud },
      { id: 'staff', scope: 'staff', label: 'Staff', description: 'Coaches and support staff', actions: crud },
      { id: 'fixtures', scope: 'fixtures', label: 'Fixtures', description: 'Matches, squads, and results', actions: crud },
      { id: 'training', scope: 'training', label: 'Training', description: 'Sessions and attendance', actions: crud },
      { id: 'injuries', scope: 'injuries', label: 'Injuries', description: 'Injury register and clearance', actions: crud },
      {
        id: 'medical',
        scope: 'medical',
        label: 'Medical',
        description: 'Medical notes, guardian details, and injury history',
        actions: ['view', 'edit'],
      },
      {
        id: 'performance',
        scope: 'performance',
        label: 'Performance',
        description: 'Assessments, match events, availability, and scoring',
        actions: ['view', 'create', 'edit', 'delete', 'administer'],
      },
    ],
  },
  {
    id: 'club',
    label: 'Club',
    modules: [
      { id: 'members', scope: 'members', label: 'Members', description: 'Subscription members registry', actions: crudExport },
      { id: 'income', scope: 'income', label: 'Income', description: 'Receipts and other income', actions: crudExport },
      {
        id: 'expenses',
        scope: 'expenses',
        label: 'Expenses',
        description: 'Club expenses and approvals',
        actions: [...crudExport, 'approve'],
      },
    ],
  },
  {
    id: 'insights',
    label: 'Insights',
    modules: [
      { id: 'reports', scope: 'reports', label: 'Reports', description: 'Finance, membership, and rugby reports', actions: ['view', 'export'] },
      {
        id: 'notifications',
        scope: 'notifications',
        label: 'Notifications',
        description: 'Templates, broadcasts, and delivery log',
        actions: ['view', 'create', 'edit', 'administer'],
      },
    ],
  },
  {
    id: 'admin',
    label: 'Administration',
    modules: [
      { id: 'users', scope: 'users', label: 'Users', description: 'People, roles, and access', actions: ['view', 'administer'] },
      { id: 'config', scope: 'config', label: 'Config', description: 'Master data and club settings', actions: ['view', 'create', 'edit', 'delete', 'administer'] },
      { id: 'audit-trail', scope: 'audit_trail', label: 'Audit trail', description: 'Change history', actions: ['view', 'export'] },
    ],
  },
];

export function toPermissionKey(scope: PermissionScope, action: PermissionAction): PermissionKey {
  return `${scope}.${action}`;
}

export function accessCatalogModules(): AccessModuleDefinition[] {
  return ACCESS_GROUPS.flatMap((group) => group.modules);
}

export function catalogPermissionKeys(): PermissionKey[] {
  return [
    ...new Set(
      accessCatalogModules().flatMap((item) => item.actions.map((action) => toPermissionKey(item.scope, action))),
    ),
  ];
}

export const ALL_PERMISSIONS: PermissionKey[] = catalogPermissionKeys();

export function isPermissionKey(value: string): value is PermissionKey {
  return (ALL_PERMISSIONS as string[]).includes(value);
}

export function hasPermission(
  granted: ReadonlySet<string> | readonly string[],
  key: string,
): boolean {
  const set = granted instanceof Set ? granted : new Set(granted);
  if (set.has(key)) return true;
  if (set.has('*.*') || set.has('*')) return true;
  const [scope, action] = key.split('.');
  if (scope && set.has(`${scope}.*`)) return true;
  if (action && set.has(`*.${action}`)) return true;
  return false;
}

export const SYSTEM_ROLES = {
  admin: 'admin',
  editor: 'editor',
  auditor: 'auditor',
} as const;

export type SystemRole = (typeof SYSTEM_ROLES)[keyof typeof SYSTEM_ROLES];

export const ASSIGNABLE_ROLE_KEYS = ['admin', 'editor', 'auditor'] as const;
export type AssignableRoleKey = (typeof ASSIGNABLE_ROLE_KEYS)[number];

export const ASSIGNABLE_ROLE_OPTIONS: ReadonlyArray<{
  key: AssignableRoleKey;
  label: string;
  description: string;
}> = [
  { key: 'admin', label: 'Admin', description: 'Full access. Manage users, settings, and every club area.' },
  { key: 'editor', label: 'Editor', description: 'Create and update day-to-day club records.' },
  { key: 'auditor', label: 'Auditor', description: 'Read-only access to reports, lists, and the audit trail.' },
];

export function catalogKeysForRole(role: SystemRole): PermissionKey[] {
  if (role === SYSTEM_ROLES.admin) return catalogPermissionKeys();
  if (role === SYSTEM_ROLES.auditor) {
    return accessCatalogModules()
      .filter((item) => item.actions.includes('view'))
      .map((item) => toPermissionKey(item.scope, 'view'));
  }
  return accessCatalogModules().flatMap((item) =>
    item.actions
      .filter((action) => action !== 'administer' && action !== 'approve')
      .map((action) => toPermissionKey(item.scope, action)),
  );
}

export function matchAssignableRole(granted: readonly string[]): AssignableRoleKey | null {
  const selected = new Set(granted);
  for (const role of ASSIGNABLE_ROLE_KEYS) {
    const expected = catalogKeysForRole(role);
    if (expected.length === selected.size && expected.every((key) => selected.has(key))) {
      return role;
    }
  }
  return null;
}

export function accessColumnKeys(item: AccessModuleDefinition, column: AccessColumnAction): PermissionKey[] {
  if (!item.actions.includes(column)) return [];
  return [toPermissionKey(item.scope, column)];
}

export function moduleHasAccessColumn(item: AccessModuleDefinition, column: AccessColumnAction): boolean {
  return item.actions.includes(column);
}

export function accessSectionKeys(items: readonly AccessModuleDefinition[]): PermissionKey[] {
  return [...new Set(items.flatMap((item) => item.actions.map((action) => toPermissionKey(item.scope, action))))];
}

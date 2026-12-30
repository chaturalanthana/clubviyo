import { useMemo } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AppShell, type NavModule } from '@cluberp/ui';
import { api } from '../api.js';
import { useAuth } from '../auth.js';
import { FirstLoginPasswordGate } from '../components/first-login-password-gate.js';
import { icons } from '../nav-icons.js';

const SPORT_LABELS: Record<string, string> = {
  rugby: 'Rugby',
  cricket: 'Cricket',
  badminton: 'Badminton',
  tennis: 'Tennis',
  football: 'Football',
  basketball: 'Basketball',
  swimming: 'Swimming',
  athletics: 'Athletics',
};

function buildModules(sportLabel: string): NavModule[] {
  return [
  {
    id: 'dashboard',
    label: 'Dashboard',
    icon: icons.dashboard,
    hideSubnav: true,
    groups: [{ label: 'Overview', items: [{ to: '/', label: 'Dashboard', permission: 'dashboard.view', icon: icons.activity }] }],
  },
  {
    id: 'rugby',
    label: sportLabel,
    icon: icons.users,
    groups: [
      {
        label: 'Team',
        items: [
          { to: '/rugby/players', label: 'Players', permission: 'players.view', icon: icons.users },
          { to: '/rugby/squads', label: 'Squads', permission: 'squads.view', icon: icons.clipboard },
          { to: '/rugby/staff', label: 'Staff', permission: 'staff.view', icon: icons.users },
          { to: '/rugby/fixtures', label: 'Fixtures', permission: 'fixtures.view', icon: icons.calendar },
          { to: '/rugby/training', label: 'Training', permission: 'training.view', icon: icons.activity },
          { to: '/rugby/injuries', label: 'Injuries', permission: 'injuries.view', icon: icons.shield },
        ],
      },
    ],
  },
  {
    id: 'members',
    label: 'Members',
    icon: icons.users,
    groups: [{ label: 'Registry', items: [{ to: '/members', label: 'Members', permission: 'members.view', icon: icons.users }] }],
  },
  {
    id: 'income',
    label: 'Income',
    icon: icons.receipt,
    groups: [{ label: 'Income', items: [{ to: '/income', label: 'Income', permission: 'income.view', icon: icons.receipt }] }],
  },
  {
    id: 'expenses',
    label: 'Expenses',
    icon: icons.wallet,
    groups: [{ label: 'Expenses', items: [{ to: '/expenses', label: 'Expenses', permission: 'expenses.view', icon: icons.wallet }] }],
  },
  {
    id: 'reports',
    label: 'Reports',
    icon: icons.file,
    showSubnavGroups: true,
    subnavLayout: 'vertical',
    groups: [
      {
        label: 'Finance',
        showLabel: true,
        items: [
          { to: '/reports/income-expense', label: 'Income vs expense', permission: 'reports.view', icon: icons.receipt },
          { to: '/reports/arrears', label: 'Outstanding subscriptions', permission: 'reports.view', icon: icons.wallet },
        ],
      },
      {
        label: 'Members',
        showLabel: true,
        items: [{ to: '/reports/membership', label: 'Membership summary', permission: 'reports.view', icon: icons.users }],
      },
      {
        label: sportLabel,
        showLabel: true,
        items: [
          { to: '/reports/attendance', label: 'Attendance', permission: 'reports.view', icon: icons.activity },
          { to: '/reports/injuries', label: 'Injury register', permission: 'reports.view', icon: icons.shield },
          { to: '/reports/fixtures', label: 'Fixtures and results', permission: 'reports.view', icon: icons.calendar },
        ],
      },
    ],
  },
  {
    id: 'users',
    label: 'Users',
    icon: icons.users,
    subnavLayout: 'vertical',
    groups: [
      {
        label: 'Access',
        items: [
          { to: '/users', label: 'Users', permission: 'users.view', icon: icons.users },
          { to: '/users/roles', label: 'Roles', permission: 'users.view', icon: icons.settings },
        ],
      },
    ],
  },
  {
    id: 'config',
    label: 'Config',
    icon: icons.settings,
    showSubnavGroups: true,
    subnavLayout: 'vertical',
    groups: [
      {
        label: sportLabel,
        showLabel: true,
        items: [
          { to: '/config/age-groups', label: 'Age groups', permission: 'config.view', icon: icons.users },
          { to: '/config/player-positions', label: 'Player positions', permission: 'config.view', icon: icons.map },
          { to: '/config/competitions', label: 'Competitions', permission: 'config.view', icon: icons.sparkle },
          { to: '/config/venues', label: 'Venues', permission: 'config.view', icon: icons.landmark },
          { to: '/config/opposition-teams', label: 'Opposition teams', permission: 'config.view', icon: icons.shield },
          { to: '/config/staff-roles', label: 'Staff roles', permission: 'config.view', icon: icons.clipboard },
          { to: '/config/injury-types', label: 'Injury types', permission: 'config.view', icon: icons.activity },
        ],
      },
      {
        label: 'Performance',
        showLabel: true,
        items: [
          { to: '/config/sports', label: 'Sports', permission: 'config.view', icon: icons.sparkle },
          { to: '/config/measurement-units', label: 'Units', permission: 'config.view', icon: icons.activity },
          { to: '/config/option-sets', label: 'Option sets', permission: 'config.view', icon: icons.clipboard },
          { to: '/config/parameters', label: 'Parameters', permission: 'config.view', icon: icons.activity },
          { to: '/config/templates', label: 'Templates', permission: 'config.view', icon: icons.file },
          { to: '/config/performance-targets', label: 'Targets', permission: 'config.view', icon: icons.sparkle },
        ],
      },
      {
        label: 'Finance',
        showLabel: true,
        items: [
          { to: '/config/income-categories', label: 'Income categories', permission: 'config.view', icon: icons.receipt },
          { to: '/config/expense-categories', label: 'Expense categories', permission: 'config.view', icon: icons.wallet },
          { to: '/config/payment-methods', label: 'Payment methods', permission: 'config.view', icon: icons.percent },
          { to: '/config/plans', label: 'Membership plans', permission: 'config.view', icon: icons.file },
        ],
      },
      {
        label: 'Club',
        showLabel: true,
        items: [
          { to: '/config/club', label: 'Club settings', permission: 'config.view', icon: icons.building },
          { to: '/config/document-designer', label: 'Document designer', permission: 'config.view', icon: icons.file },
          { to: '/config/seasons', label: 'Seasons', permission: 'config.view', icon: icons.calendar },
        ],
      },
    ],
  },
  ];
}

export function Shell() {
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const clubSettings = useQuery({
    queryKey: ['club-settings'],
    queryFn: () => api<Record<string, string | number | null>>('/v1/settings/club'),
    enabled: auth.can('config.view'),
  });
  const sportKey = String(clubSettings.data?.sportMode ?? 'rugby');
  const sportLabel = SPORT_LABELS[sportKey] ?? 'Rugby';
  const modules = useMemo(() => buildModules(sportLabel), [sportLabel]);
  const clubSettingName = clubSettings.data?.legalName ?? clubSettings.data?.name;
  const headerClubName =
    typeof clubSettingName === 'string' && clubSettingName.trim() ? clubSettingName.trim() : auth.membership?.tenantName;
  if (auth.me?.user.mustChangePassword && auth.accessToken && auth.tenantId) {
    const currentMe = auth.me;
    const token = auth.accessToken;
    const tenantId = auth.tenantId;
    return (
      <FirstLoginPasswordGate
        email={currentMe.user.email}
        onCompleted={async () => {
          auth.setSession(token, tenantId, {
            ...currentMe,
            user: { ...currentMe.user, mustChangePassword: false },
          });
        }}
        onLogout={async () => {
          await api('/v1/auth/logout', { method: 'POST' }).catch(() => {});
          auth.clear();
        }}
      />
    );
  }

  return (
    <AppShell
      title="ClubViYo"
      tenantName={headerClubName}
      userName={auth.me?.user.displayName}
      userEmail={auth.me?.user.email}
      userRole={auth.membership?.roleKey}
      currentPath={location.pathname}
      can={auth.can}
      modules={modules}
      onNavigate={navigate}
      onLogout={() => {
        void api('/v1/auth/logout', { method: 'POST' }).finally(() => {
          auth.clear();
          navigate('/login');
        });
      }}
    >
      <Outlet />
    </AppShell>
  );
}

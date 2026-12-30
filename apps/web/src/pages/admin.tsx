import { useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AppShell,
  Button,
  DataTable,
  FilterBar,
  FormField,
  Modal,
  PageHeader,
  StatusBadge,
  TextInput,
  feedback,
  type NavModule,
} from '@cluberp/ui';
import { itemsAsList } from '../list-response.js';
import { ACTION_COLUMN_BASE, OpenActionButton, RowActions } from '../row-actions.js';
import { useListPaging } from '../use-list-paging.js';
import { useMemo } from 'react';
import { platformApi, PlatformApiClientError } from '../platform-api.js';
import { usePlatformAuth } from '../platform-auth.js';
import { setAccessToken, setPlatformActingAsTenant, setTenantId } from '../api.js';
import { AuthLayout, authSubmitClass, fieldInputClass } from './auth-layout.js';
import { icons } from '../nav-icons.js';
import type { PlatformTenantListItem } from '@cluberp/shared';

const platformModules: NavModule[] = [
  { id: 'overview', label: 'Overview', icon: icons.dashboard, groups: [{ label: 'Overview', items: [{ to: '/admin', label: 'Overview', icon: icons.dashboard }] }] },
  { id: 'tenants', label: 'Clubs', icon: icons.building, groups: [{ label: 'Clubs', items: [{ to: '/admin/tenants', label: 'Clubs', icon: icons.building }] }] },
];

export function AdminLoginPage() {
  const auth = usePlatformAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [signingIn, setSigningIn] = useState(false);
  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSigningIn(true);
    try {
      const result = await platformApi<{ accessToken: string; admin: { id: string; email: string; displayName: string } }>(
        '/v1/platform/auth/login',
        { method: 'POST', body: JSON.stringify({ email, password }) },
      );
      auth.setSession(result.accessToken, { admin: result.admin });
      navigate('/admin');
    } catch (error) {
      setSigningIn(false);
      if (error instanceof PlatformApiClientError) feedback.fromApi(error.body);
      else feedback.error('Sign-in failed.');
    }
  };
  return (
    <AuthLayout panelEyebrow="Platform" panelTitle="Manage every club" panelBody="Create clubs and open a workspace." panelFooter="Separate from club sign-in.">
      <form className="space-y-4" onSubmit={(event) => void onSubmit(event)}>
        <h1 className="text-2xl font-semibold">Platform admin</h1>
        <FormField label="Email" htmlFor="platform-email">
          <TextInput id="platform-email" className={fieldInputClass} value={email} onChange={(e) => setEmail(e.target.value)} />
        </FormField>
        <FormField label="Password" htmlFor="platform-password">
          <TextInput id="platform-password" type="password" className={fieldInputClass} value={password} onChange={(e) => setPassword(e.target.value)} />
        </FormField>
        <Button type="submit" className={authSubmitClass} loading={signingIn}>
          {signingIn ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>
    </AuthLayout>
  );
}

export function AdminShell() {
  const auth = usePlatformAuth();
  const navigate = useNavigate();
  const location = useLocation();
  return (
    <AppShell
      title="ClubERP"
      userName={auth.me?.admin.displayName}
      userEmail={auth.me?.admin.email}
      userRole="Platform admin"
      modules={platformModules}
      can={() => true}
      currentPath={location.pathname}
      onNavigate={navigate}
      onLogout={() => {
        auth.clear();
        navigate('/admin/login');
      }}
    >
      <Outlet />
    </AppShell>
  );
}

export function AdminOverviewPage() {
  return <PageHeader title="Platform overview" />;
}

export function AdminTenantsPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const auth = usePlatformAuth();
  const query = useQuery({
    queryKey: ['platform-tenants'],
    queryFn: () => platformApi<{ items: PlatformTenantListItem[] }>('/v1/platform/tenants'),
  });
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [applied, setApplied] = useState('');
  const [tenantName, setTenantName] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const { offset, setOffset, limit, setLimit } = useListPaging();
  const data = useMemo(
    () =>
      itemsAsList(query.data?.items, {
        search: applied,
        match: (row, value) => `${row.name} ${row.slug}`.toLowerCase().includes(value),
        limit,
        offset,
      }),
    [query.data, applied, limit, offset],
  );
  const create = useMutation({
    mutationFn: () =>
      platformApi('/v1/platform/tenants', {
        method: 'POST',
        body: JSON.stringify({ tenantName, displayName, email, password }),
      }),
    onSuccess: () => {
      feedback.success('Club created.');
      setOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['platform-tenants'] });
    },
  });

  return (
    <div>
      <PageHeader title="Clubs" />
      <FilterBar
        search={search}
        onSearchChange={setSearch}
        placeholder="Search clubs"
        onSubmit={() => {
          setOffset(0);
          setApplied(search);
        }}
        onReset={() => {
          setSearch('');
          setApplied('');
          setOffset(0);
        }}
        actions={<Button onClick={() => setOpen(true)}>New</Button>}
      />
      <DataTable
        data={data}
        loading={query.isLoading}
        onPageChange={setOffset}
        onLimitChange={setLimit}
        columns={[
          { id: 'name', header: 'Name', cell: (row) => row.name },
          { id: 'slug', header: 'Slug', className: 'w-44 whitespace-nowrap', headerClassName: 'w-44', cell: (row) => row.slug },
          { id: 'status', header: 'Status', className: 'w-32 whitespace-nowrap', headerClassName: 'w-32', cell: (row) => <StatusBadge status={row.status} /> },
          {
            ...ACTION_COLUMN_BASE,
            cell: (row) => (
              <RowActions>
                <OpenActionButton
                  label="Open club"
                  onClick={() => {
                    if (!auth.accessToken) return;
                    setAccessToken(auth.accessToken);
                    setTenantId(row.id);
                    setPlatformActingAsTenant({ active: true, tenantName: row.name });
                    navigate('/');
                  }}
                />
              </RowActions>
            ),
          },
        ]}
      />
      <Modal open={open} title="New club" onOpenChange={setOpen}>
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            create.mutate();
          }}
        >
          <FormField label="Club name" htmlFor="club-name" required>
            <TextInput id="club-name" value={tenantName} onChange={(e) => setTenantName(e.target.value)} />
          </FormField>
          <FormField label="Admin name" htmlFor="club-admin" required>
            <TextInput id="club-admin" value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
          </FormField>
          <FormField label="Admin email" htmlFor="club-email" required>
            <TextInput id="club-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </FormField>
          <FormField label="Password" htmlFor="club-password" required>
            <TextInput id="club-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </FormField>
          <Button type="submit">Save</Button>
        </form>
      </Modal>
    </div>
  );
}

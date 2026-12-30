import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ASSIGNABLE_ROLE_OPTIONS,
  catalogKeysForRole,
  type CreateUserRequest,
  type ListResponse,
  type UserListItem,
} from '@cluberp/shared';
import { Button, FormField, SelectInput, TextInput, feedback } from '@cluberp/ui';
import { api, ApiClientError } from '../api.js';
import { UserAccessMatrix } from './user-access-matrix.js';

type RoleKey = CreateUserRequest['roleKey'];
type SectionKey = 'account' | 'access';

export function UserFormPage() {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [section, setSection] = useState<SectionKey>('account');
  const [hydratedId, setHydratedId] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [roleKey, setRoleKey] = useState<RoleKey>('editor');
  const [status, setStatus] = useState<'active' | 'inactive'>('active');
  const [permissions, setPermissions] = useState<string[]>(catalogKeysForRole('editor'));
  const [squadScope, setSquadScope] = useState<'all' | 'assigned'>('all');

  const usersQuery = useQuery({
    queryKey: ['users-all'],
    enabled: isEdit,
    queryFn: () => api<ListResponse<UserListItem>>('/v1/users?limit=100&offset=0'),
  });

  const existingUser = isEdit ? (usersQuery.data?.items ?? []).find((u) => u.id === id) ?? null : null;

  useEffect(() => {
    if (!existingUser || hydratedId === existingUser.id) return;
    setDisplayName(existingUser.displayName);
    setEmail(existingUser.email);
    setPassword('');
    setRoleKey(
      (ASSIGNABLE_ROLE_OPTIONS.some((r) => r.key === existingUser.roleKey)
        ? existingUser.roleKey
        : 'editor') as RoleKey,
    );
    setStatus(existingUser.status === 'inactive' ? 'inactive' : 'active');
    setPermissions(
      existingUser.permissions?.length
        ? existingUser.permissions
        : catalogKeysForRole(
            (ASSIGNABLE_ROLE_OPTIONS.some((r) => r.key === existingUser.roleKey)
              ? existingUser.roleKey
              : 'editor') as RoleKey,
          ),
    );
    setSquadScope(existingUser.squadScope === 'assigned' ? 'assigned' : 'all');
    setHydratedId(existingUser.id);
  }, [existingUser, hydratedId]);

  const save = useMutation({
    mutationFn: async () => {
      if (isEdit && id) {
        const body: Record<string, unknown> = {
          displayName: displayName.trim(),
          roleKey,
          permissions,
          squadScope,
        };
        if (password.trim()) body.password = password.trim();
        await api(`/v1/users/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
        if (existingUser && status !== existingUser.status) {
          await api(`/v1/users/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
        }
      } else {
        await api('/v1/users', {
          method: 'POST',
          body: JSON.stringify({
            displayName: displayName.trim(),
            email: email.trim(),
            password,
            roleKey,
            permissions,
            squadScope,
          }),
        });
      }
    },
    onSuccess: () => {
      feedback.success(isEdit ? 'User updated.' : 'User created.');
      void queryClient.invalidateQueries({ queryKey: ['users'] });
      void queryClient.invalidateQueries({ queryKey: ['users-all'] });
      navigate('/users');
    },
    onError: (error) => {
      if (error instanceof ApiClientError) feedback.fromApi(error.body);
      else feedback.error('Could not save user.');
    },
  });

  const navItems: { key: SectionKey; label: string; badge?: string }[] = [
    { key: 'account', label: 'Account details' },
    {
      key: 'access',
      label: 'Access control',
      badge: permissions.length ? String(permissions.length) : undefined,
    },
  ];

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!displayName.trim() || (!isEdit && (!email.trim() || !password))) {
      setSection('account');
      feedback.error('Please complete the required account fields.');
      return;
    }
    save.mutate();
  };

  return (
    <form onSubmit={handleSubmit} className="mx-auto max-w-6xl space-y-5 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-line)] pb-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate('/users')}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--color-line)] bg-white text-[var(--color-ink)] hover:bg-[var(--color-bg)]"
            aria-label="Back to users"
            title="Back to users"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4" aria-hidden>
              <path d="M19 12H5" />
              <path d="M12 19l-7-7 7-7" />
            </svg>
          </button>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-[var(--color-ink)]">
              {isEdit ? `Edit user${existingUser?.displayName ? ` — ${existingUser.displayName}` : ''}` : 'New user'}
            </h1>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button type="button" variant="secondary" onClick={() => navigate('/users')}>
            Cancel
          </Button>
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? 'Saving...' : isEdit ? 'Save changes' : 'Create user'}
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        <aside className="w-full shrink-0 lg:w-60">
          <nav
            aria-label="User form sections"
            className="flex flex-row gap-1 overflow-x-auto rounded-xl border border-[var(--color-line)] bg-white p-2 lg:flex-col"
          >
            {navItems.map((item) => {
              const active = section === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setSection(item.key)}
                  className={`flex min-w-[150px] items-center justify-between rounded-lg px-3 py-2.5 text-left transition-colors lg:min-w-0 ${
                    active
                      ? 'bg-[var(--color-ink)] text-white'
                      : 'text-[var(--color-ink)] hover:bg-[var(--color-bg)]'
                  }`}
                >
                  <p className="text-sm font-semibold leading-tight">{item.label}</p>
                  {item.badge ? (
                    <span
                      className={`ml-2 inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-bold ${
                        active ? 'bg-white/20 text-white' : 'bg-[var(--color-brand-tint)] text-[var(--color-ink)]'
                      }`}
                    >
                      {item.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>
        </aside>

        <div className="min-w-0 flex-1 space-y-5">
          {section === 'account' ? (
            <section className="rounded-xl border border-[var(--color-line)] bg-white p-6 space-y-6">
              <h2 className="text-base font-semibold text-[var(--color-ink)]">Account details</h2>
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="Name" htmlFor="displayName" required>
                  <TextInput
                    id="displayName"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                  />
                </FormField>
                <FormField label="Email" htmlFor="email" required>
                  <TextInput
                    id="email"
                    type="email"
                    required
                    disabled={isEdit}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </FormField>
                <FormField label={isEdit ? 'New password (optional)' : 'Password'} htmlFor="password" required={!isEdit}>
                  <TextInput
                    id="password"
                    type="password"
                    required={!isEdit}
                    placeholder={isEdit ? 'Leave blank to keep current' : 'Min 10 characters'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </FormField>
                <FormField label="Role preset" htmlFor="roleKey">
                  <SelectInput
                    id="roleKey"
                    value={roleKey}
                    onChange={(event) => {
                      const nextRole = event.target.value as RoleKey;
                      setRoleKey(nextRole);
                      setPermissions(catalogKeysForRole(nextRole));
                    }}
                  >
                    {ASSIGNABLE_ROLE_OPTIONS.map((role) => (
                      <option key={role.key} value={role.key}>
                        {role.label}
                      </option>
                    ))}
                  </SelectInput>
                </FormField>
                <FormField label="Squad scope" htmlFor="squadScope">
                  <SelectInput
                    id="squadScope"
                    value={squadScope}
                    onChange={(event) => setSquadScope(event.target.value as 'all' | 'assigned')}
                  >
                    <option value="all">All squads</option>
                    <option value="assigned">Assigned squads only</option>
                  </SelectInput>
                </FormField>
                {isEdit ? (
                  <FormField label="Status" htmlFor="userStatus">
                    <SelectInput
                      id="userStatus"
                      value={status}
                      onChange={(e) => setStatus(e.target.value as 'active' | 'inactive')}
                    >
                      <option value="active">Active</option>
                      <option value="inactive">Inactive</option>
                    </SelectInput>
                  </FormField>
                ) : null}
              </div>
              <div className="flex justify-end border-t border-[var(--color-line)] pt-4">
                <Button type="button" variant="secondary" onClick={() => setSection('access')}>
                  Next: Access control
                </Button>
              </div>
            </section>
          ) : null}

          {section === 'access' ? (
            <section className="rounded-xl border border-[var(--color-line)] bg-white p-6 space-y-5">
              <UserAccessMatrix value={permissions} onChange={setPermissions} />
              <div className="flex justify-between border-t border-[var(--color-line)] pt-4">
                <Button type="button" variant="secondary" onClick={() => setSection('account')}>
                  Back: Account details
                </Button>
                <Button type="submit" disabled={save.isPending}>
                  {save.isPending ? 'Saving...' : isEdit ? 'Save changes' : 'Create user'}
                </Button>
              </div>
            </section>
          ) : null}
        </div>
      </div>
    </form>
  );
}

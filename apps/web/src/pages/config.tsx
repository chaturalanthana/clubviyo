import { NAMED_REGISTRIES, type SportMode } from '@cluberp/shared';
import {
  IconBallAmericanFootball,
  IconBallBasketball,
  IconBallFootball,
  IconBallTennis,
  IconCricket,
  IconRun,
  IconSwimming,
} from '@tabler/icons-react';
import { NamedRegistryPage } from './named-registry.js';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Button,
  DataTable,
  DateInput,
  FilterBar,
  FormField,
  Modal,
  PageHeader,
  SelectInput,
  StatusBadge,
  TextInput,
  feedback,
} from '@cluberp/ui';
import { api } from '../api.js';
import { itemsAsList } from '../list-response.js';
import { ACTION_COLUMN_BASE, EditActionButton, RowActions } from '../row-actions.js';
import { useListPaging } from '../use-list-paging.js';
import { useMemo, useRef, useState } from 'react';

export function RegistryRoutePage({ registryKey }: { registryKey: string }) {
  const registry = NAMED_REGISTRIES.find((item) => item.key === registryKey);
  if (!registry) return <p>Unknown registry.</p>;
  return <NamedRegistryPage title={registry.title} path={`/v1/${registry.key}`} description={`Maintain ${registry.title.toLowerCase()}.`} />;
}

function BadmintonShuttleIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="28"
      height="28"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M9 17a3 3 0 0 0 6 0v-1.5H9V17Z" />
      <path d="M9 15.5L5.5 5.5l3.5 2 3-4 3 4 3.5-2L15 15.5" />
      <path d="M12 15.5V4" />
      <path d="M7.5 11.5h9" />
    </svg>
  );
}

const SPORT_OPTIONS: { key: SportMode; label: string; icon: React.ReactNode }[] = [
  { key: 'rugby', label: 'Rugby', icon: <IconBallAmericanFootball size={28} stroke={1.75} /> },
  { key: 'cricket', label: 'Cricket', icon: <IconCricket size={28} stroke={1.75} /> },
  { key: 'badminton', label: 'Badminton', icon: <BadmintonShuttleIcon /> },
  { key: 'tennis', label: 'Tennis', icon: <IconBallTennis size={28} stroke={1.75} /> },
  { key: 'football', label: 'Football', icon: <IconBallFootball size={28} stroke={1.75} /> },
  { key: 'basketball', label: 'Basketball', icon: <IconBallBasketball size={28} stroke={1.75} /> },
  { key: 'swimming', label: 'Swimming', icon: <IconSwimming size={28} stroke={1.75} /> },
  { key: 'athletics', label: 'Athletics', icon: <IconRun size={28} stroke={1.75} /> },
];

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function _clubInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'CL';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0]}${parts[parts.length - 1]![0]}`.toUpperCase();
}

export function ClubSettingsPage() {
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const query = useQuery({
    queryKey: ['club-settings'],
    queryFn: () => api<Record<string, string | number | null>>('/v1/settings/club'),
  });
  const [form, setForm] = useState<Record<string, string | number | null>>({});
  const [dragging, setDragging] = useState(false);
  const isDirty = Object.keys(form).length > 0;

  const save = useMutation({
    mutationFn: () => {
      const payload: Record<string, string | number | null> = { ...form };
      if (typeof payload.financialYearStartMonth === 'string') {
        payload.financialYearStartMonth = Number(payload.financialYearStartMonth);
      }
      if (typeof payload.offlineNormalHours === 'string') {
        payload.offlineNormalHours = Number(payload.offlineNormalHours);
      }
      if (typeof payload.offlineMedicalHours === 'string') {
        payload.offlineMedicalHours = Number(payload.offlineMedicalHours);
      }
      return api('/v1/settings/club', { method: 'PATCH', body: JSON.stringify(payload) });
    },
    onSuccess: () => {
      setForm({});
      feedback.success('Club profile saved.');
      void queryClient.invalidateQueries({ queryKey: ['club-settings'] });
      for (const key of ['squads', 'parameters', 'templates', 'performance-targets']) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
    onError: (err: Error) => {
      feedback.error(err.message || 'Could not save club settings.');
    },
  });

  const value = (key: string) => {
    if (key in form) return String(form[key] ?? '');
    return String(query.data?.[key] ?? '');
  };

  const logoData = 'logoData' in form ? (form.logoData as string | null) : ((query.data?.logoData as string | null) ?? null);
  const legalName = value('legalName') || 'Your Club';
  const email = value('email');
  const mobile = value('mobile');
  const addressLine1 = value('addressLine1');
  const city = value('city');
  const country = value('country');
  const baseCurrency = value('baseCurrency') || 'LKR';
  const fyMonth = Number(value('financialYearStartMonth') || '1');
  const smsSenderId = value('smsSenderId');
  const offlineNormalHours = value('offlineNormalHours') || '72';
  const offlineMedicalHours = value('offlineMedicalHours') || '24';
  const sportMode = (value('sportMode') || 'rugby') as SportMode;
  const activeSport = SPORT_OPTIONS.find((item) => item.key === sportMode) ?? SPORT_OPTIONS[0]!;
  const locationText = [city, country].filter(Boolean).join(', ');

  const setField = (key: string, next: string | number | null) =>
    setForm((current) => ({ ...current, [key]: next }));

  const onLogoSelected = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) readLogoFile(file);
  };

  const readLogoFile = (file: File) => {
    if (!file.type.startsWith('image/')) {
      feedback.error('Please select an image file (PNG, JPG, WebP, or SVG).');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      feedback.error('Logo must be smaller than 2 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setField('logoData', reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-8">
      <div className="rounded-2xl border border-[var(--color-line)] bg-white p-6">
        <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={onLogoSelected} />
        <div className="flex flex-col gap-6 md:flex-row md:items-center">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              const file = event.dataTransfer.files?.[0];
              if (file) readLogoFile(file);
            }}
            title={logoData ? 'Change logo' : 'Upload logo'}
            aria-label={logoData ? 'Change club logo' : 'Upload club logo'}
            className={`group relative flex h-36 w-36 shrink-0 items-center justify-center overflow-hidden rounded-2xl border-2 bg-[var(--color-bg)] transition-colors ${
              dragging
                ? 'border-[var(--color-brand)]'
                : logoData
                  ? 'border-[var(--color-line)]'
                  : 'border-dashed border-[var(--color-line)] hover:border-[var(--color-brand)]'
            }`}
          >
            {logoData ? (
              <img src={logoData} alt={`${legalName} logo`} className="h-full w-full object-contain p-3" />
            ) : (
              <span className="flex flex-col items-center gap-1.5 text-[var(--color-muted)]">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className="h-7 w-7" aria-hidden>
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <path d="M17 8l-5-5-5 5" />
                  <path d="M12 3v12" />
                </svg>
                <span className="text-xs font-medium">Upload logo</span>
              </span>
            )}
            {logoData ? (
              <span className="absolute inset-0 flex items-center justify-center bg-black/45 text-xs font-semibold text-white opacity-0 transition-opacity group-hover:opacity-100">
                Change logo
              </span>
            ) : null}
          </button>

          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-2xl font-bold tracking-tight text-[var(--color-ink)]">{legalName}</h1>
              <span
                className="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold text-[var(--color-brand-strong)]"
                style={{ background: 'color-mix(in srgb, var(--color-brand) 14%, transparent)' }}
              >
                {baseCurrency}
              </span>
            </div>
            <p className="text-sm text-[var(--color-muted)]">{locationText || 'Add your club city and country below'}</p>
            <div className="flex flex-wrap gap-2 pt-1">
              {email ? (
                <span className="rounded-full bg-[var(--color-bg)] px-3 py-1 text-xs text-[var(--color-ink)]">{email}</span>
              ) : null}
              {mobile ? (
                <span className="rounded-full bg-[var(--color-bg)] px-3 py-1 text-xs text-[var(--color-ink)]">{mobile}</span>
              ) : null}
              {smsSenderId ? (
                <span className="rounded-full bg-[var(--color-bg)] px-3 py-1 text-xs text-[var(--color-ink)]">
                  SMS: {smsSenderId}
                </span>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-xs text-[var(--color-muted)]">
              <span>PNG, JPG, WebP or SVG, up to 2 MB. Click or drop an image on the logo.</span>
              {logoData ? (
                <button
                  type="button"
                  className="font-medium text-[var(--color-danger,#dc2626)] hover:underline"
                  onClick={() => setField('logoData', null)}
                >
                  Remove logo
                </button>
              ) : null}
            </div>
          </div>

          <div className="flex items-center gap-2 md:self-start">
            {isDirty ? (
              <Button type="button" variant="ghost" onClick={() => setForm({})}>
                Discard
              </Button>
            ) : null}
            <Button type="button" disabled={!isDirty || save.isPending} onClick={() => save.mutate()}>
              {save.isPending ? 'Saving...' : 'Save changes'}
            </Button>
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <aside className="space-y-4 lg:col-span-4">
          <div className="rounded-xl border border-[var(--color-line)] bg-white p-5">
            <h2 className="text-sm font-semibold text-[var(--color-ink)]">Intro</h2>
            <dl className="mt-4 space-y-3 text-sm">
              <div className="flex justify-between gap-3 border-b border-[var(--color-line)] pb-2.5">
                <dt className="text-[var(--color-muted)]">Club</dt>
                <dd className="text-right font-medium text-[var(--color-ink)]">{legalName}</dd>
              </div>
              <div className="flex justify-between gap-3 border-b border-[var(--color-line)] pb-2.5">
                <dt className="text-[var(--color-muted)]">Sport</dt>
                <dd className="text-right font-medium text-[var(--color-ink)]">{activeSport.label}</dd>
              </div>
              <div className="flex justify-between gap-3 border-b border-[var(--color-line)] pb-2.5">
                <dt className="text-[var(--color-muted)]">Location</dt>
                <dd className="text-right font-medium text-[var(--color-ink)]">
                  {locationText || '—'}
                </dd>
              </div>
              <div className="flex justify-between gap-3 border-b border-[var(--color-line)] pb-2.5">
                <dt className="text-[var(--color-muted)]">Address</dt>
                <dd className="text-right font-medium text-[var(--color-ink)]">
                  {addressLine1 || '—'}
                </dd>
              </div>
              <div className="flex justify-between gap-3 border-b border-[var(--color-line)] pb-2.5">
                <dt className="text-[var(--color-muted)]">Currency</dt>
                <dd className="text-right font-medium text-[var(--color-ink)]">{baseCurrency}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-[var(--color-muted)]">Financial year</dt>
                <dd className="text-right font-medium text-[var(--color-ink)]">
                  Starts {MONTHS[Math.max(0, Math.min(11, fyMonth - 1))]}
                </dd>
              </div>
            </dl>
          </div>
        </aside>

        <div className="space-y-5 lg:col-span-8">
          <section className="rounded-xl border border-[var(--color-line)] bg-white p-5">
            <h2 className="text-sm font-semibold text-[var(--color-ink)]">Sport mode</h2>
            <p className="mt-1 text-xs text-[var(--color-muted)]">
              The only sport this club uses. If you change it, all squads move to the new sport. Parameters, templates and
              targets of the previous sport are hidden, and return if you switch back.
            </p>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {SPORT_OPTIONS.map((sport) => {
                const selected = sport.key === sportMode;
                return (
                  <button
                    key={sport.key}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setField('sportMode', sport.key)}
                    className={`relative flex flex-col items-center justify-center gap-2 rounded-xl border px-3 py-4 text-center transition-colors ${
                      selected
                        ? 'border-[var(--color-ink)] bg-[var(--color-brand-tint)] text-[var(--color-ink)]'
                        : 'border-[var(--color-line)] bg-white text-[var(--color-muted)] hover:border-[var(--color-ink)]/40 hover:text-[var(--color-ink)]'
                    }`}
                  >
                    {selected ? (
                      <span className="absolute top-2 right-2 flex h-4 w-4 items-center justify-center rounded-full bg-[var(--color-accent)] text-white">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className="h-2.5 w-2.5" aria-hidden>
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                      </span>
                    ) : null}
                    <span className={selected ? 'text-[var(--color-ink)]' : 'text-[var(--color-muted)]'}>
                      {sport.icon}
                    </span>
                    <span className="text-xs font-semibold">{sport.label}</span>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="rounded-xl border border-[var(--color-line)] bg-white p-5">
            <h2 className="text-sm font-semibold text-[var(--color-ink)]">
              Identity &amp; contact
            </h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <FormField label="Club legal name" htmlFor="legalName">
                  <TextInput
                    id="legalName"
                    placeholder="e.g. Colombo Rugby Club"
                    value={value('legalName')}
                    onChange={(event) => setField('legalName', event.target.value)}
                  />
                </FormField>
              </div>
              <FormField label="Email address" htmlFor="email">
                <TextInput
                  id="email"
                  type="email"
                  placeholder="info@club.org"
                  value={email}
                  onChange={(event) => setField('email', event.target.value)}
                />
              </FormField>
              <FormField label="Mobile / phone" htmlFor="mobile">
                <TextInput
                  id="mobile"
                  placeholder="+94 77 123 4567"
                  value={mobile}
                  onChange={(event) => setField('mobile', event.target.value)}
                />
              </FormField>
            </div>
          </section>

          <section className="rounded-xl border border-[var(--color-line)] bg-white p-5">
            <h2 className="text-sm font-semibold text-[var(--color-ink)]">Location</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <FormField label="Street address" htmlFor="addressLine1">
                  <TextInput
                    id="addressLine1"
                    placeholder="Street and building"
                    value={addressLine1}
                    onChange={(event) => setField('addressLine1', event.target.value)}
                  />
                </FormField>
              </div>
              <FormField label="City" htmlFor="city">
                <TextInput
                  id="city"
                  placeholder="Colombo"
                  value={city}
                  onChange={(event) => setField('city', event.target.value)}
                />
              </FormField>
              <FormField label="Country" htmlFor="country">
                <TextInput
                  id="country"
                  placeholder="Sri Lanka"
                  value={country}
                  onChange={(event) => setField('country', event.target.value)}
                />
              </FormField>
            </div>
          </section>

          <section className="rounded-xl border border-[var(--color-line)] bg-white p-5">
            <h2 className="text-sm font-semibold text-[var(--color-ink)]">
              Finance &amp; messaging
            </h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-3">
              <FormField label="Base currency" htmlFor="baseCurrency">
                <TextInput
                  id="baseCurrency"
                  maxLength={3}
                  placeholder="LKR"
                  value={baseCurrency}
                  onChange={(event) =>
                    setField('baseCurrency', event.target.value.toUpperCase())
                  }
                />
              </FormField>
              <FormField label="Financial year start" htmlFor="financialYearStartMonth">
                <SelectInput
                  id="financialYearStartMonth"
                  value={String(fyMonth)}
                  onChange={(event) =>
                    setField('financialYearStartMonth', Number(event.target.value))
                  }
                >
                  {MONTHS.map((label, index) => (
                    <option key={label} value={String(index + 1)}>
                      {label}
                    </option>
                  ))}
                </SelectInput>
              </FormField>
              <FormField label="SMS sender ID" htmlFor="smsSenderId">
                <TextInput
                  id="smsSenderId"
                  maxLength={20}
                  placeholder="CLUBERP"
                  value={smsSenderId}
                  onChange={(event) => setField('smsSenderId', event.target.value)}
                />
              </FormField>
            </div>
          </section>

          <section className="rounded-xl border border-[var(--color-line)] bg-white p-5">
            <h2 className="text-sm font-semibold text-[var(--color-ink)]">Offline access</h2>
            <p className="mt-1 text-sm text-[var(--color-muted)]">
              Hours since the last server check. Medical hours cannot be longer than normal hours.
            </p>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <FormField label="Normal offline hours" htmlFor="offlineNormalHours">
                <TextInput
                  id="offlineNormalHours"
                  type="number"
                  min={1}
                  max={720}
                  value={offlineNormalHours}
                  onChange={(event) => setField('offlineNormalHours', event.target.value)}
                />
              </FormField>
              <FormField label="Medical offline hours" htmlFor="offlineMedicalHours">
                <TextInput
                  id="offlineMedicalHours"
                  type="number"
                  min={1}
                  max={720}
                  value={offlineMedicalHours}
                  onChange={(event) => setField('offlineMedicalHours', event.target.value)}
                />
              </FormField>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

type Plan = {
  id: string;
  code: string;
  name: string;
  fee: string;
  billingCycle: string;
  graceDays: number;
  status: string;
};

type Season = { id: string; code: string; name: string; startDate: string; endDate: string; status: string };

export function PlansPage() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['plans'],
    queryFn: () => api<{ items: Plan[] }>('/v1/membership-plans'),
  });
  const [search, setSearch] = useState('');
  const [applied, setApplied] = useState('');
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState<Plan | null>(null);
  const [form, setForm] = useState({ name: '', fee: '0.00', billingCycle: 'annual', graceDays: '7' });
  const { offset, setOffset, limit, setLimit } = useListPaging();
  const data = useMemo(
    () =>
      itemsAsList(query.data?.items, {
        search: applied,
        match: (row, value) => `${row.code} ${row.name}`.toLowerCase().includes(value),
        limit,
        offset,
      }),
    [query.data, applied, limit, offset],
  );
  const save = useMutation({
    mutationFn: () =>
      api(edit ? `/v1/membership-plans/${edit.id}` : '/v1/membership-plans', {
        method: edit ? 'PATCH' : 'POST',
        body: JSON.stringify({
          name: form.name,
          fee: form.fee,
          billingCycle: form.billingCycle,
          graceDays: Number(form.graceDays),
        }),
      }),
    onSuccess: () => {
      feedback.success(edit ? 'Plan updated.' : 'Plan created.');
      setOpen(false);
      setEdit(null);
      void queryClient.invalidateQueries({ queryKey: ['plans'] });
    },
  });
  return (
    <div>
      <PageHeader title="Membership plans" />
      <FilterBar
        search={search}
        onSearchChange={setSearch}
        placeholder="Search plans"
        onSubmit={() => {
          setOffset(0);
          setApplied(search);
        }}
        onReset={() => {
          setSearch('');
          setApplied('');
          setOffset(0);
        }}
        actions={
          <Button
            onClick={() => {
              setEdit(null);
              setForm({ name: '', fee: '0.00', billingCycle: 'annual', graceDays: '7' });
              setOpen(true);
            }}
          >
            New
          </Button>
        }
      />
      <DataTable
        data={data}
        loading={query.isLoading}
        onPageChange={setOffset}
        onLimitChange={setLimit}
        columns={[
          { id: 'code', header: 'Code', className: 'w-32 whitespace-nowrap', headerClassName: 'w-32', cell: (row) => row.code },
          { id: 'name', header: 'Name', cell: (row) => row.name },
          { id: 'fee', header: 'Fee', align: 'right', className: 'w-32 whitespace-nowrap', headerClassName: 'w-32 text-right', cell: (row) => row.fee },
          { id: 'cycle', header: 'Cycle', className: 'w-32 whitespace-nowrap', headerClassName: 'w-32', cell: (row) => row.billingCycle },
          { id: 'status', header: 'Status', className: 'w-32 whitespace-nowrap', headerClassName: 'w-32', cell: (row) => <StatusBadge status={row.status} /> },
          {
            ...ACTION_COLUMN_BASE,
            cell: (row) => (
              <RowActions>
                <EditActionButton
                  onClick={() => {
                    setEdit(row);
                    setForm({
                      name: row.name,
                      fee: row.fee,
                      billingCycle: row.billingCycle,
                      graceDays: String(row.graceDays),
                    });
                    setOpen(true);
                  }}
                />
              </RowActions>
            ),
          },
        ]}
      />
      <Modal open={open} title={edit ? 'Edit plan' : 'New plan'} onOpenChange={setOpen}>
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate();
          }}
        >
          <FormField label="Name" htmlFor="plan-name" required>
            <TextInput id="plan-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </FormField>
          <FormField label="Fee" htmlFor="plan-fee" required>
            <TextInput id="plan-fee" value={form.fee} onChange={(e) => setForm({ ...form, fee: e.target.value })} />
          </FormField>
          <FormField label="Billing cycle" htmlFor="plan-cycle">
            <SelectInput
              id="plan-cycle"
              value={form.billingCycle}
              onChange={(e) => setForm({ ...form, billingCycle: e.target.value })}
            >
              <option value="monthly">Monthly</option>
              <option value="quarterly">Quarterly</option>
              <option value="annual">Annual</option>
            </SelectInput>
          </FormField>
          <FormField label="Grace days" htmlFor="plan-grace">
            <TextInput
              id="plan-grace"
              value={form.graceDays}
              onChange={(e) => setForm({ ...form, graceDays: e.target.value })}
            />
          </FormField>
          <Button type="submit">Save</Button>
        </form>
      </Modal>
    </div>
  );
}

export function SeasonsPage() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['seasons'],
    queryFn: () => api<{ items: Season[] }>('/v1/seasons'),
  });
  const [search, setSearch] = useState('');
  const [applied, setApplied] = useState('');
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState<Season | null>(null);
  const [form, setForm] = useState({ name: '', startDate: '2026-01-01', endDate: '2026-12-31' });
  const { offset, setOffset, limit, setLimit } = useListPaging();
  const data = useMemo(
    () =>
      itemsAsList(query.data?.items, {
        search: applied,
        match: (row, value) => `${row.code} ${row.name}`.toLowerCase().includes(value),
        limit,
        offset,
      }),
    [query.data, applied, limit, offset],
  );
  const save = useMutation({
    mutationFn: () =>
      api(edit ? `/v1/seasons/${edit.id}` : '/v1/seasons', {
        method: edit ? 'PATCH' : 'POST',
        body: JSON.stringify(form),
      }),
    onSuccess: () => {
      feedback.success(edit ? 'Season updated.' : 'Season created.');
      setOpen(false);
      setEdit(null);
      void queryClient.invalidateQueries({ queryKey: ['seasons'] });
    },
  });
  return (
    <div>
      <PageHeader title="Seasons" />
      <FilterBar
        search={search}
        onSearchChange={setSearch}
        placeholder="Search seasons"
        onSubmit={() => {
          setOffset(0);
          setApplied(search);
        }}
        onReset={() => {
          setSearch('');
          setApplied('');
          setOffset(0);
        }}
        actions={
          <Button
            onClick={() => {
              setEdit(null);
              setForm({ name: '', startDate: '2026-01-01', endDate: '2026-12-31' });
              setOpen(true);
            }}
          >
            New
          </Button>
        }
      />
      <DataTable
        data={data}
        loading={query.isLoading}
        onPageChange={setOffset}
        onLimitChange={setLimit}
        columns={[
          { id: 'code', header: 'Code', className: 'w-32 whitespace-nowrap', headerClassName: 'w-32', cell: (row) => row.code },
          { id: 'name', header: 'Name', cell: (row) => row.name },
          { id: 'start', header: 'Start', className: 'w-32 whitespace-nowrap', headerClassName: 'w-32', cell: (row) => row.startDate },
          { id: 'end', header: 'End', className: 'w-32 whitespace-nowrap', headerClassName: 'w-32', cell: (row) => row.endDate },
          { id: 'status', header: 'Status', className: 'w-32 whitespace-nowrap', headerClassName: 'w-32', cell: (row) => <StatusBadge status={row.status} /> },
          {
            ...ACTION_COLUMN_BASE,
            cell: (row) => (
              <RowActions>
                <EditActionButton
                  onClick={() => {
                    setEdit(row);
                    setForm({ name: row.name, startDate: row.startDate, endDate: row.endDate });
                    setOpen(true);
                  }}
                />
              </RowActions>
            ),
          },
        ]}
      />
      <Modal open={open} title={edit ? 'Edit season' : 'New season'} onOpenChange={setOpen}>
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate();
          }}
        >
          <FormField label="Name" htmlFor="season-name" required>
            <TextInput id="season-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </FormField>
          <FormField label="Start date" htmlFor="season-start" required>
            <DateInput
              id="season-start"
              value={form.startDate}
              onChange={(e) => setForm({ ...form, startDate: e.target.value })}
            />
          </FormField>
          <FormField label="End date" htmlFor="season-end" required>
            <DateInput
              id="season-end"
              value={form.endDate}
              onChange={(e) => setForm({ ...form, endDate: e.target.value })}
            />
          </FormField>
          <Button type="submit">Save</Button>
        </form>
      </Modal>
    </div>
  );
}

export function ProvidersPage() {
  const [smsSenderId, setSmsSenderId] = useState('');
  const save = useMutation({
    mutationFn: () => api('/v1/settings/notifications', { method: 'PATCH', body: JSON.stringify({ smsSenderId }) }),
    onSuccess: () => feedback.success('Provider settings saved.'),
  });
  return (
    <div className="max-w-xl space-y-3">
      <PageHeader title="Notification providers" />
      <FormField label="SMS sender ID" htmlFor="smsSenderId">
        <TextInput id="smsSenderId" value={smsSenderId} onChange={(e) => setSmsSenderId(e.target.value)} />
      </FormField>
      <Button type="button" onClick={() => save.mutate()}>
        Save
      </Button>
    </div>
  );
}

import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ListResponse } from '@cluberp/shared';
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
import { api, ApiClientError } from '../api.js';
import { PlayerPhoto } from '../components/player-photo.js';
import { WinCelebrationOverlay } from '../components/win-celebration.js';
import { MatchSetupModal } from './match-setup-modal.js';
import { itemsAsList } from '../list-response.js';
import { ACTION_COLUMN_BASE, EditActionButton, OpenActionButton, ResultActionButton, RowActions } from '../row-actions.js';
import { useListPaging } from '../use-list-paging.js';

type Player = {
  id: string;
  code: string;
  firstName: string;
  lastName: string;
  status: string;
  squadId: string | null;
  dateOfBirth?: string | null;
  phone?: string | null;
  email?: string | null;
  hasPhoto?: boolean;
  jerseyNumber?: string | null;
};

type Squad = {
  id: string;
  code: string;
  name: string;
  status: string;
  ageGroupId: string | null;
  seasonId: string | null;
  sportId: string | null;
};

type Sport = { id: string; name: string; status: string };

type Staff = {
  id: string;
  code: string;
  firstName: string;
  lastName: string;
  status: string;
  staffRoleId: string | null;
  phone: string | null;
  email: string | null;
  squadIds: string[];
};

type Fixture = {
  id: string;
  homeAway: string;
  kickoffAt: string;
  status: string;
  squadId: string | null;
  opponentId: string | null;
  venueId: string | null;
  result: { homeScore: number; awayScore: number } | null;
};

type Training = { id: string; startsAt: string; squadId: string; notes: string | null };
type Injury = {
  id: string;
  playerId: string;
  playerName: string;
  occurredOn: string;
  status: string;
  severity: string;
  notes: string | null;
};

function namedOptions(path: string) {
  return api<ListResponse<{ id: string; name: string }>>(`${path}?limit=100&offset=0`);
}

export function PlayersPage() {
  const [search, setSearch] = useState('');
  const [applied, setApplied] = useState('');
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState<Player | null>(null);
  const [form, setForm] = useState({ firstName: '', lastName: '', squadId: '', phone: '', email: '' });
  const { offset, setOffset, limit, setLimit } = useListPaging();
  const queryClient = useQueryClient();
  const squads = useQuery({ queryKey: ['squads'], queryFn: () => api<{ items: Squad[] }>('/v1/squads') });
  const query = useQuery({
    queryKey: ['players', applied, offset, limit],
    queryFn: () =>
      api<ListResponse<Player>>(`/v1/players?limit=${limit}&offset=${offset}&search=${encodeURIComponent(applied)}`),
  });
  const save = useMutation({
    mutationFn: () =>
      api(edit ? `/v1/players/${edit.id}` : '/v1/players', {
        method: edit ? 'PATCH' : 'POST',
        body: JSON.stringify({
          firstName: form.firstName,
          lastName: form.lastName,
          squadId: form.squadId || null,
          phone: form.phone || null,
          email: form.email || null,
        }),
      }),
    onSuccess: () => {
      feedback.success(edit ? 'Player updated.' : 'Player created.');
      setOpen(false);
      setEdit(null);
      void queryClient.invalidateQueries({ queryKey: ['players'] });
    },
    onError: (error) => {
      if (error instanceof ApiClientError) feedback.fromApi(error.body);
      else feedback.error('Save failed.');
    },
  });

  const navigate = useNavigate();
  const openCreate = () => {
    navigate('/rugby/players/new');
  };

  return (
    <div>
      <PageHeader title="Players" />
      <FilterBar
        search={search}
        onSearchChange={setSearch}
        placeholder="Search players"
        onSubmit={() => {
          setOffset(0);
          setApplied(search);
        }}
        onReset={() => {
          setSearch('');
          setApplied('');
          setOffset(0);
        }}
        actions={<Button onClick={openCreate}>New</Button>}
      />
      <DataTable
        data={query.data}
        loading={query.isLoading}
        error={query.error instanceof Error ? query.error.message : undefined}
        onPageChange={setOffset}
        onLimitChange={setLimit}
        onRowClick={(row) => navigate(`/rugby/players/${row.code}/edit`)}
        columns={[
          {
            id: 'photo',
            header: 'Photo',
            className: 'w-16',
            headerClassName: 'w-16',
            cell: (row) => (
              <PlayerPhoto playerId={row.id} hasPhoto={row.hasPhoto} alt={`${row.firstName} ${row.lastName}`} />
            ),
          },
          { id: 'code', header: 'Code', className: 'w-32 whitespace-nowrap', headerClassName: 'w-32', cell: (row) => row.code },
          {
            id: 'name',
            header: 'Name',
            cell: (row) => (
              <Link to={`/rugby/players/${row.code}/edit`} className="font-medium text-[var(--color-ink)] hover:underline">
                {row.firstName} {row.lastName}
              </Link>
            ),
          },
          { id: 'status', header: 'Status', className: 'w-32 whitespace-nowrap', headerClassName: 'w-32', cell: (row) => <StatusBadge status={row.status} /> },
          {
            ...ACTION_COLUMN_BASE,
            cell: (row) => (
              <RowActions>
                <EditActionButton onClick={() => navigate(`/rugby/players/${row.code}/edit`)} />
              </RowActions>
            ),
          },
        ]}
      />
      <Modal open={open} title={edit ? 'Edit player' : 'New player'} onOpenChange={setOpen}>
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate();
          }}
        >
          <FormField label="First name" htmlFor="fn" required>
            <TextInput id="fn" value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} />
          </FormField>
          <FormField label="Last name" htmlFor="ln" required>
            <TextInput id="ln" value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} />
          </FormField>
          <FormField label="Squad" htmlFor="squad">
            <SelectInput id="squad" value={form.squadId} onChange={(e) => setForm({ ...form, squadId: e.target.value })}>
              <option value="">Unassigned</option>
              {(squads.data?.items ?? []).map((squad) => (
                <option key={squad.id} value={squad.id}>
                  {squad.name}
                </option>
              ))}
            </SelectInput>
          </FormField>
          <FormField label="Phone" htmlFor="phone">
            <TextInput id="phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </FormField>
          <FormField label="Email" htmlFor="email">
            <TextInput id="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </FormField>
          <Button type="submit">Save</Button>
        </form>
      </Modal>
    </div>
  );
}

export function PlayerProfilePage() {
  const { id } = useParams();
  const query = useQuery({
    queryKey: ['player', id],
    queryFn: () => api<Player & { injuries: unknown[]; attendance: unknown[]; matches: unknown[] }>(`/v1/players/${id}`),
  });
  const player = query.data;
  if (!player) return null;
  return (
    <div className="space-y-4">
      <PageHeader title={`${player.firstName} ${player.lastName}`} description={player.code} />
      <PlayerPhoto
        playerId={player.id}
        hasPhoto={Boolean((player as Player & { photoData?: string | null; hasPhoto?: boolean }).photoData) || Boolean((player as Player).hasPhoto)}
        alt={`${player.firstName} ${player.lastName}`}
        className="h-24 w-24"
      />
      <p>Matches: {player.matches.length}</p>
      <p>Attendance records: {player.attendance.length}</p>
      <p>Injuries: {player.injuries.length}</p>
    </div>
  );
}

export function SquadsPage() {
  const [search, setSearch] = useState('');
  const [applied, setApplied] = useState('');
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState<Squad | null>(null);
  const [form, setForm] = useState({ name: '', ageGroupId: '', seasonId: '', sportId: '', status: 'active' });
  const { offset, setOffset, limit, setLimit } = useListPaging();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const query = useQuery({ queryKey: ['squads'], queryFn: () => api<{ items: Squad[] }>('/v1/squads') });
  const ageGroups = useQuery({ queryKey: ['age-groups'], queryFn: () => namedOptions('/v1/age-groups') });
  const seasons = useQuery({
    queryKey: ['seasons'],
    queryFn: () => api<{ items: Array<{ id: string; name: string }> }>('/v1/seasons'),
  });
  const sports = useQuery({ queryKey: ['sports'], queryFn: () => api<{ items: Sport[] }>('/v1/sports') });
  const sportLabel = (id: string) => {
    if (sports.isLoading) return 'Loading…';
    const sport = sports.data?.items.find((item) => item.id === id);
    if (!sport) return 'Unknown sport';
    return sport.status === 'active' ? sport.name : `${sport.name} (inactive)`;
  };
  const activeSports = (sports.data?.items ?? []).filter((item) => item.status === 'active');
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
      api(edit ? `/v1/squads/${edit.id}` : '/v1/squads', {
        method: edit ? 'PATCH' : 'POST',
        body: JSON.stringify({
          name: form.name,
          ageGroupId: form.ageGroupId || null,
          seasonId: form.seasonId || null,
          sportId: form.sportId || null,
          status: form.status,
        }),
      }),
    onSuccess: () => {
      feedback.success(edit ? 'Squad updated.' : 'Squad created.');
      setOpen(false);
      setEdit(null);
      void queryClient.invalidateQueries({ queryKey: ['squads'] });
    },
    onError: (error) => {
      if (error instanceof ApiClientError) feedback.fromApi(error.body);
      else feedback.error('Save failed.');
    },
  });

  return (
    <div>
      <PageHeader title="Squads" />
      <FilterBar
        search={search}
        onSearchChange={setSearch}
        placeholder="Search squads"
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
              setForm({ name: '', ageGroupId: '', seasonId: '', sportId: '', status: 'active' });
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
        error={query.error instanceof Error ? query.error.message : undefined}
        onPageChange={setOffset}
        onLimitChange={setLimit}
        onRowClick={(row) => navigate(`/rugby/squads/${row.code}`)}
        columns={[
          { id: 'code', header: 'Code', className: 'w-32 whitespace-nowrap', headerClassName: 'w-32', cell: (row) => row.code },
          {
            id: 'name',
            header: 'Name',
            cell: (row) => (
              <Link to={`/rugby/squads/${row.code}`} className="font-medium text-[var(--color-ink)] hover:underline">
                {row.name}
              </Link>
            ),
          },
          { id: 'sport', header: 'Sport', cell: (row) => (row.sportId ? sportLabel(row.sportId) : '—') },
          { id: 'status', header: 'Status', className: 'w-32 whitespace-nowrap', headerClassName: 'w-32', cell: (row) => <StatusBadge status={row.status} /> },
          {
            ...ACTION_COLUMN_BASE,
            cell: (row) => (
              <RowActions>
                <OpenActionButton label="Manage players" onClick={() => navigate(`/rugby/squads/${row.code}`)} />
                <EditActionButton
                  onClick={() => {
                    setEdit(row);
                    setForm({
                      name: row.name,
                      ageGroupId: row.ageGroupId ?? '',
                      seasonId: row.seasonId ?? '',
                      sportId: row.sportId ?? '',
                      status: row.status,
                    });
                    setOpen(true);
                  }}
                />
              </RowActions>
            ),
          },
        ]}
      />
      <Modal open={open} title={edit ? 'Edit squad' : 'New squad'} onOpenChange={setOpen}>
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate();
          }}
        >
          <FormField label="Name" htmlFor="squad-name" required>
            <TextInput id="squad-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </FormField>
          <FormField label="Age group" htmlFor="age-group">
            <SelectInput
              id="age-group"
              value={form.ageGroupId}
              onChange={(e) => setForm({ ...form, ageGroupId: e.target.value })}
            >
              <option value="">None</option>
              {(ageGroups.data?.items ?? []).map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </SelectInput>
          </FormField>
          <FormField label="Season" htmlFor="season">
            <SelectInput id="season" value={form.seasonId} onChange={(e) => setForm({ ...form, seasonId: e.target.value })}>
              <option value="">None</option>
              {(seasons.data?.items ?? []).map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </SelectInput>
          </FormField>
          <FormField label="Sport" htmlFor="squad-sport">
            <SelectInput id="squad-sport" value={form.sportId} onChange={(e) => setForm({ ...form, sportId: e.target.value })}>
              <option value="">None</option>
              {form.sportId && !activeSports.some((item) => item.id === form.sportId) ? (
                <option value={form.sportId}>{sportLabel(form.sportId)}</option>
              ) : null}
              {activeSports.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </SelectInput>
          </FormField>
          {edit ? (
            <FormField label="Status" htmlFor="squad-status">
              <SelectInput
                id="squad-status"
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value })}
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </SelectInput>
            </FormField>
          ) : null}
          <Button type="submit">Save</Button>
        </form>
      </Modal>
    </div>
  );
}

export function StaffPage() {
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [applied, setApplied] = useState('');
  const { offset, setOffset, limit, setLimit } = useListPaging();
  const query = useQuery({ queryKey: ['staff'], queryFn: () => api<{ items: Staff[] }>('/v1/staff') });
  const data = useMemo(
    () =>
      itemsAsList(query.data?.items, {
        search: applied,
        match: (row, value) => `${row.code} ${row.firstName} ${row.lastName}`.toLowerCase().includes(value),
        limit,
        offset,
      }),
    [query.data, applied, limit, offset],
  );

  return (
    <div>
      <PageHeader title="Staff" />
      <FilterBar
        search={search}
        onSearchChange={setSearch}
        placeholder="Search staff"
        onSubmit={() => {
          setOffset(0);
          setApplied(search);
        }}
        onReset={() => {
          setSearch('');
          setApplied('');
          setOffset(0);
        }}
        actions={<Button onClick={() => navigate('/rugby/staff/new')}>New</Button>}
      />
      <DataTable
        data={data}
        loading={query.isLoading}
        onPageChange={setOffset}
        onLimitChange={setLimit}
        onRowClick={(row) => navigate(`/rugby/staff/${row.code}/edit`)}
        columns={[
          { id: 'code', header: 'Code', className: 'w-32 whitespace-nowrap', headerClassName: 'w-32', cell: (row) => row.code },
          {
            id: 'name',
            header: 'Name',
            cell: (row) => (
              <Link className="font-medium text-[var(--color-brand-strong)]" to={`/rugby/staff/${row.code}/edit`}>
                {row.firstName} {row.lastName}
              </Link>
            ),
          },
          { id: 'status', header: 'Status', className: 'w-32 whitespace-nowrap', headerClassName: 'w-32', cell: (row) => <StatusBadge status={row.status} /> },
          {
            ...ACTION_COLUMN_BASE,
            cell: (row) => (
              <RowActions>
                <EditActionButton onClick={() => navigate(`/rugby/staff/${row.code}/edit`)} />
              </RowActions>
            ),
          },
        ]}
      />
    </div>
  );
}

export function FixturesPage() {
  const [search, setSearch] = useState('');
  const [applied, setApplied] = useState('');
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState<Fixture | null>(null);
  const [resultFor, setResultFor] = useState<Fixture | null>(null);
  const [setupFor, setSetupFor] = useState<Fixture | null>(null);
  const [homeScore, setHomeScore] = useState('0');
  const [awayScore, setAwayScore] = useState('0');
  const [form, setForm] = useState({
    homeAway: 'home',
    kickoffAt: '',
    squadId: '',
    opponentId: '',
    venueId: '',
  });
  const [addingOpponent, setAddingOpponent] = useState(false);
  const [newOpponentName, setNewOpponentName] = useState('');
  const [addingVenue, setAddingVenue] = useState(false);
  const [newVenueName, setNewVenueName] = useState('');
  const { offset, setOffset, limit, setLimit } = useListPaging();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ['fixtures'], queryFn: () => api<{ items: Fixture[] }>('/v1/fixtures') });
  const squads = useQuery({ queryKey: ['squads'], queryFn: () => api<{ items: Squad[] }>('/v1/squads') });
  const opponents = useQuery({ queryKey: ['opponents'], queryFn: () => namedOptions('/v1/opposition-teams') });
  const venues = useQuery({ queryKey: ['venues'], queryFn: () => namedOptions('/v1/venues') });
  const createOpponent = useMutation({
    mutationFn: (name: string) =>
      api<{ id: string; name: string }>('/v1/opposition-teams', {
        method: 'POST',
        body: JSON.stringify({ name: name.trim() }),
      }),
    onSuccess: (created) => {
      feedback.success(`Opponent "${created.name}" created.`);
      setForm((prev) => ({ ...prev, opponentId: created.id }));
      setNewOpponentName('');
      setAddingOpponent(false);
      void queryClient.invalidateQueries({ queryKey: ['opponents'] });
    },
    onError: (error) => {
      if (error instanceof ApiClientError) feedback.fromApi(error.body);
      else feedback.error('Could not create opponent.');
    },
  });
  const createVenue = useMutation({
    mutationFn: (name: string) =>
      api<{ id: string; name: string }>('/v1/venues', {
        method: 'POST',
        body: JSON.stringify({ name: name.trim() }),
      }),
    onSuccess: (created) => {
      feedback.success(`Venue "${created.name}" created.`);
      setForm((prev) => ({ ...prev, venueId: created.id }));
      setNewVenueName('');
      setAddingVenue(false);
      void queryClient.invalidateQueries({ queryKey: ['venues'] });
    },
    onError: (error) => {
      if (error instanceof ApiClientError) feedback.fromApi(error.body);
      else feedback.error('Could not create venue.');
    },
  });
  const data = useMemo(
    () =>
      itemsAsList(query.data?.items, {
        search: applied,
        match: (row, value) => `${row.homeAway} ${row.status} ${row.kickoffAt}`.toLowerCase().includes(value),
        limit,
        offset,
      }),
    [query.data, applied, limit, offset],
  );
  const [celebrateWin, setCelebrateWin] = useState(false);
  const save = useMutation({
    mutationFn: () =>
      api(edit ? `/v1/fixtures/${edit.id}` : '/v1/fixtures', {
        method: edit ? 'PATCH' : 'POST',
        body: JSON.stringify({
          homeAway: form.homeAway,
          kickoffAt: new Date(form.kickoffAt).toISOString(),
          squadId: form.squadId || null,
          opponentId: form.opponentId || null,
          venueId: form.venueId || null,
        }),
      }),
    onSuccess: () => {
      feedback.success(edit ? 'Fixture updated.' : 'Fixture created.');
      setOpen(false);
      setEdit(null);
      void queryClient.invalidateQueries({ queryKey: ['fixtures'] });
    },
  });
  const saveResult = useMutation({
    mutationFn: () => {
      return api(`/v1/fixtures/${resultFor!.id}/result`, {
        method: 'POST',
        body: JSON.stringify({ homeScore: Number(homeScore), awayScore: Number(awayScore) }),
      });
    },
    onSuccess: () => {
      feedback.success('Result saved.');
      setResultFor(null);
      void queryClient.invalidateQueries({ queryKey: ['fixtures'] });
    },
  });

  return (
    <div>
      <PageHeader title="Fixtures and results" />
      <FilterBar
        search={search}
        onSearchChange={setSearch}
        placeholder="Search fixtures"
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
              setForm({ homeAway: 'home', kickoffAt: '', squadId: '', opponentId: '', venueId: '' });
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
          { id: 'kickoff', header: 'Kickoff', cell: (row) => new Date(row.kickoffAt).toLocaleString() },
          { id: 'side', header: 'Side', className: 'w-32 whitespace-nowrap', headerClassName: 'w-32', cell: (row) => <StatusBadge size="document" status={row.homeAway} /> },
          { id: 'status', header: 'Status', className: 'w-40 whitespace-nowrap', headerClassName: 'w-40', cell: (row) => <StatusBadge size="document" status={row.status} /> },
          {
            id: 'result',
            header: 'Result',
            className: 'w-28 whitespace-nowrap',
            headerClassName: 'w-28',
            cell: (row) => {
              if (!row.result) return '—';
              const ourScore = row.homeAway === 'home' ? row.result.homeScore : row.result.awayScore;
              const oppScore = row.homeAway === 'home' ? row.result.awayScore : row.result.homeScore;
              const won = ourScore > oppScore;
              return (
                <span className={`text-lg font-bold ${won ? 'text-[var(--color-success)]' : 'text-[var(--color-danger)]'}`}>
                  {ourScore}–{oppScore}
                </span>
              );
            },
          },
          {
            ...ACTION_COLUMN_BASE,
            cell: (row) => (
              <RowActions>
                <EditActionButton
                  onClick={() => {
                    setEdit(row);
                    setForm({
                      homeAway: row.homeAway,
                      kickoffAt: row.kickoffAt.slice(0, 16),
                      squadId: row.squadId ?? '',
                      opponentId: row.opponentId ?? '',
                      venueId: row.venueId ?? '',
                    });
                    setOpen(true);
                  }}
                />
                <OpenActionButton
                  label="Match squad"
                  onClick={() => setSetupFor(row)}
                />
                <ResultActionButton
                  onClick={() => {
                    setResultFor(row);
                    setHomeScore(String(row.result?.homeScore ?? 0));
                    setAwayScore(String(row.result?.awayScore ?? 0));
                  }}
                />
              </RowActions>
            ),
          },
        ]}
      />
      <Modal
        open={open}
        title={edit ? 'Edit fixture' : 'New fixture'}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) {
            setAddingOpponent(false);
            setAddingVenue(false);
          }
        }}
      >
        <form
          className="space-y-5"
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate();
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Kickoff date" htmlFor="kickoff-date" required>
              <DateInput
                id="kickoff-date"
                value={form.kickoffAt.split('T')[0] ?? ''}
                onChange={(e) => {
                  const time = form.kickoffAt.split('T')[1] || '15:00';
                  setForm({ ...form, kickoffAt: e.target.value ? `${e.target.value}T${time}` : '' });
                }}
              />
            </FormField>
            <FormField label="Kickoff time" htmlFor="kickoff-time" required>
              <TextInput
                id="kickoff-time"
                type="time"
                required
                value={form.kickoffAt.split('T')[1]?.slice(0, 5) ?? '15:00'}
                onChange={(e) => {
                  const date = form.kickoffAt.split('T')[0] || new Date().toISOString().slice(0, 10);
                  setForm({ ...form, kickoffAt: `${date}T${e.target.value || '15:00'}` });
                }}
              />
            </FormField>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex w-full min-w-0 flex-col gap-2">
              <span className="text-sm font-medium leading-none text-[var(--color-ink)]">Home / away</span>
              <div className="grid h-11 grid-cols-2 gap-1 rounded-[var(--radius-sm)] border border-[var(--color-line)] bg-[var(--color-bg)] p-1">
                {(['home', 'away'] as const).map((side) => {
                  const active = form.homeAway === side;
                  return (
                    <button
                      key={side}
                      type="button"
                      onClick={() => setForm({ ...form, homeAway: side })}
                      className={`rounded-md text-sm font-semibold capitalize transition-colors ${
                        active
                          ? 'bg-[var(--color-ink)] text-white'
                          : 'text-[var(--color-muted)] hover:text-[var(--color-ink)]'
                      }`}
                    >
                      {side}
                    </button>
                  );
                })}
              </div>
            </div>
            <FormField label="Squad" htmlFor="fsquad">
              <SelectInput id="fsquad" value={form.squadId} onChange={(e) => setForm({ ...form, squadId: e.target.value })}>
                <option value="">Unassigned</option>
                {(squads.data?.items ?? []).map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </SelectInput>
            </FormField>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label htmlFor="opponent" className="text-sm font-medium leading-none text-[var(--color-ink)]">
                Opponent
              </label>
              <button
                type="button"
                onClick={() => setAddingOpponent((v) => !v)}
                className="text-xs font-semibold text-[var(--color-brand)] hover:underline"
              >
                {addingOpponent ? 'Cancel' : '+ New opponent'}
              </button>
            </div>
            <SelectInput
              id="opponent"
              value={form.opponentId}
              onChange={(e) => setForm({ ...form, opponentId: e.target.value })}
            >
              <option value="">Unassigned</option>
              {(opponents.data?.items ?? []).map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </SelectInput>
            {addingOpponent ? (
              <div className="flex items-center gap-2 rounded-lg border border-[var(--color-line)] bg-[var(--color-bg)] p-2">
                <TextInput
                  placeholder="Opponent team name"
                  value={newOpponentName}
                  onChange={(e) => setNewOpponentName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      if (newOpponentName.trim()) createOpponent.mutate(newOpponentName);
                    }
                  }}
                />
                <Button
                  type="button"
                  disabled={!newOpponentName.trim() || createOpponent.isPending}
                  onClick={() => createOpponent.mutate(newOpponentName)}
                >
                  {createOpponent.isPending ? 'Adding...' : 'Add'}
                </Button>
              </div>
            ) : null}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label htmlFor="venue" className="text-sm font-medium leading-none text-[var(--color-ink)]">
                Venue
              </label>
              <button
                type="button"
                onClick={() => setAddingVenue((v) => !v)}
                className="text-xs font-semibold text-[var(--color-brand)] hover:underline"
              >
                {addingVenue ? 'Cancel' : '+ New venue'}
              </button>
            </div>
            <SelectInput id="venue" value={form.venueId} onChange={(e) => setForm({ ...form, venueId: e.target.value })}>
              <option value="">Unassigned</option>
              {(venues.data?.items ?? []).map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </SelectInput>
            {addingVenue ? (
              <div className="flex items-center gap-2 rounded-lg border border-[var(--color-line)] bg-[var(--color-bg)] p-2">
                <TextInput
                  placeholder="Venue name"
                  value={newVenueName}
                  onChange={(e) => setNewVenueName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      if (newVenueName.trim()) createVenue.mutate(newVenueName);
                    }
                  }}
                />
                <Button
                  type="button"
                  disabled={!newVenueName.trim() || createVenue.isPending}
                  onClick={() => createVenue.mutate(newVenueName)}
                >
                  {createVenue.isPending ? 'Adding...' : 'Add'}
                </Button>
              </div>
            ) : null}
          </div>

          <div className="flex justify-end gap-2 border-t border-[var(--color-line)] pt-4">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? 'Saving...' : edit ? 'Save changes' : 'Create fixture'}
            </Button>
          </div>
        </form>
      </Modal>
      <Modal open={Boolean(resultFor)} title="Record result" onOpenChange={(next) => !next && setResultFor(null)}>
        <form
          className="space-y-4 pt-2"
          onSubmit={(event) => {
            event.preventDefault();
            const isHome = resultFor!.homeAway === 'home';
            const ourScore = isHome ? Number(homeScore) : Number(awayScore);
            const oppScore = isHome ? Number(awayScore) : Number(homeScore);
            if (ourScore > oppScore) setCelebrateWin(true);
            saveResult.mutate();
          }}
        >
          <p className="text-sm text-[var(--color-muted)]">
            Enter the actual score. Saving a result no longer replaces an existing score with 1–0.
          </p>
          <div className="grid grid-cols-2 gap-4">
            <FormField label="Home score" htmlFor="home-score" required>
              <TextInput id="home-score" type="number" min={0} value={homeScore} onChange={(e) => setHomeScore(e.target.value)} />
            </FormField>
            <FormField label="Away score" htmlFor="away-score" required>
              <TextInput id="away-score" type="number" min={0} value={awayScore} onChange={(e) => setAwayScore(e.target.value)} />
            </FormField>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setResultFor(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saveResult.isPending}>
              Save result
            </Button>
          </div>
        </form>
      </Modal>
      <MatchSetupModal fixture={setupFor} onClose={() => setSetupFor(null)} />
      <WinCelebrationOverlay active={celebrateWin} onDone={() => setCelebrateWin(false)} />
    </div>
  );
}

export function TrainingPage() {
  const [search, setSearch] = useState('');
  const [applied, setApplied] = useState('');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ squadId: '', startsAt: '', notes: '' });
  const { offset, setOffset, limit, setLimit } = useListPaging();
  const queryClient = useQueryClient();
  const squads = useQuery({ queryKey: ['squads'], queryFn: () => api<{ items: Squad[] }>('/v1/squads') });
  const query = useQuery({ queryKey: ['training'], queryFn: () => api<{ items: Training[] }>('/v1/training') });
  const data = useMemo(
    () =>
      itemsAsList(query.data?.items, {
        search: applied,
        match: (row, value) => `${row.startsAt} ${row.notes ?? ''}`.toLowerCase().includes(value),
        limit,
        offset,
      }),
    [query.data, applied, limit, offset],
  );
  const create = useMutation({
    mutationFn: () =>
      api('/v1/training', {
        method: 'POST',
        body: JSON.stringify({
          squadId: form.squadId,
          startsAt: new Date(form.startsAt).toISOString(),
          notes: form.notes || null,
        }),
      }),
    onSuccess: () => {
      feedback.success('Training session created.');
      setOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['training'] });
    },
  });

  return (
    <div>
      <PageHeader title="Training and attendance" />
      <FilterBar
        search={search}
        onSearchChange={setSearch}
        placeholder="Search sessions"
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
              setForm({ squadId: squads.data?.items[0]?.id ?? '', startsAt: '', notes: '' });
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
          { id: 'starts', header: 'Starts', cell: (row) => new Date(row.startsAt).toLocaleString() },
          {
            id: 'squad',
            header: 'Squad',
            cell: (row) => squads.data?.items.find((item) => item.id === row.squadId)?.name ?? row.squadId,
          },
          { id: 'notes', header: 'Notes', cell: (row) => row.notes ?? '—' },
        ]}
      />
      <Modal open={open} title="New training session" onOpenChange={setOpen}>
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            create.mutate();
          }}
        >
          <FormField label="Squad" htmlFor="tsquad" required>
            <SelectInput id="tsquad" value={form.squadId} onChange={(e) => setForm({ ...form, squadId: e.target.value })}>
              <option value="">Select squad</option>
              {(squads.data?.items ?? []).map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </SelectInput>
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Date" htmlFor="tstarts-date" required>
              <DateInput
                id="tstarts-date"
                value={form.startsAt.split('T')[0] ?? ''}
                onChange={(e) => {
                  const time = form.startsAt.split('T')[1] || '16:00';
                  setForm({ ...form, startsAt: e.target.value ? `${e.target.value}T${time}` : '' });
                }}
              />
            </FormField>
            <FormField label="Time" htmlFor="tstarts-time" required>
              <TextInput
                id="tstarts-time"
                type="time"
                value={form.startsAt.split('T')[1]?.slice(0, 5) ?? '16:00'}
                onChange={(e) => {
                  const date = form.startsAt.split('T')[0] || new Date().toISOString().slice(0, 10);
                  setForm({ ...form, startsAt: `${date}T${e.target.value || '16:00'}` });
                }}
              />
            </FormField>
          </div>
          <FormField label="Notes" htmlFor="tnotes">
            <TextInput id="tnotes" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </FormField>
          <Button type="submit">Save</Button>
        </form>
      </Modal>
    </div>
  );
}

export function InjuriesPage() {
  const [search, setSearch] = useState('');
  const [applied, setApplied] = useState('');
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState<Injury | null>(null);
  const [form, setForm] = useState({ playerId: '', occurredOn: '', severity: 'minor', status: 'open', notes: '' });
  const { offset, setOffset, limit, setLimit } = useListPaging();
  const queryClient = useQueryClient();
  const players = useQuery({
    queryKey: ['players-all'],
    queryFn: () => api<ListResponse<Player>>('/v1/players?limit=100&offset=0'),
  });
  const query = useQuery({ queryKey: ['injuries'], queryFn: () => api<{ items: Injury[] }>('/v1/injuries') });
  const optionSets = useQuery({
    queryKey: ['option-sets'],
    queryFn: () =>
      api<{ items: Array<{ code: string; items: Array<{ code: string; label: string; status: string }> }> }>(
        '/v1/option-sets',
      ),
  });
  const injuryStatuses = useMemo(() => {
    const items =
      optionSets.data?.items.find((set) => set.code === 'injury_status')?.items.filter((item) => item.status === 'active') ??
      [];
    if (form.status && !items.some((item) => item.code === form.status)) {
      return [...items, { code: form.status, label: form.status, status: 'active' }];
    }
    return items;
  }, [optionSets.data, form.status]);
  const data = useMemo(
    () =>
      itemsAsList(query.data?.items, {
        search: applied,
        match: (row, value) => `${row.playerName} ${row.severity} ${row.status}`.toLowerCase().includes(value),
        limit,
        offset,
      }),
    [query.data, applied, limit, offset],
  );
  const save = useMutation({
    mutationFn: () =>
      api(edit ? `/v1/injuries/${edit.id}` : '/v1/injuries', {
        method: edit ? 'PATCH' : 'POST',
        body: JSON.stringify({
          playerId: form.playerId,
          occurredOn: form.occurredOn,
          severity: form.severity,
          status: form.status,
          notes: form.notes || null,
        }),
      }),
    onSuccess: () => {
      feedback.success(edit ? 'Injury updated.' : 'Injury recorded.');
      setOpen(false);
      setEdit(null);
      void queryClient.invalidateQueries({ queryKey: ['injuries'] });
    },
  });

  return (
    <div>
      <PageHeader title="Injuries" />
      <FilterBar
        search={search}
        onSearchChange={setSearch}
        placeholder="Search injuries"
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
              setForm({
                playerId: players.data?.items[0]?.id ?? '',
                occurredOn: new Date().toISOString().slice(0, 10),
                severity: 'minor',
                status: 'open',
                notes: '',
              });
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
          { id: 'player', header: 'Player', cell: (row) => row.playerName },
          { id: 'date', header: 'Date', className: 'w-32 whitespace-nowrap', headerClassName: 'w-32', cell: (row) => row.occurredOn },
          { id: 'severity', header: 'Severity', className: 'w-32 whitespace-nowrap', headerClassName: 'w-32', cell: (row) => row.severity },
          { id: 'status', header: 'Status', className: 'w-32 whitespace-nowrap', headerClassName: 'w-32', cell: (row) => <StatusBadge status={row.status} /> },
          {
            ...ACTION_COLUMN_BASE,
            cell: (row) => (
              <RowActions>
                <EditActionButton
                  onClick={() => {
                    setEdit(row);
                    setForm({
                      playerId: row.playerId,
                      occurredOn: row.occurredOn,
                      severity: row.severity,
                      status: row.status,
                      notes: row.notes ?? '',
                    });
                    setOpen(true);
                  }}
                />
              </RowActions>
            ),
          },
        ]}
      />
      <Modal open={open} title={edit ? 'Edit injury' : 'Record injury'} onOpenChange={setOpen}>
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate();
          }}
        >
          <FormField label="Player" htmlFor="iplayer" required>
            <SelectInput
              id="iplayer"
              value={form.playerId}
              onChange={(e) => setForm({ ...form, playerId: e.target.value })}
            >
              <option value="">Select player</option>
              {(players.data?.items ?? []).map((player) => (
                <option key={player.id} value={player.id}>
                  {player.firstName} {player.lastName}
                </option>
              ))}
            </SelectInput>
          </FormField>
          <FormField label="Occurred on" htmlFor="idate" required>
            <DateInput
              id="idate"
              value={form.occurredOn}
              onChange={(e) => setForm({ ...form, occurredOn: e.target.value })}
            />
          </FormField>
          <FormField label="Severity" htmlFor="isev">
            <SelectInput
              id="isev"
              value={form.severity}
              onChange={(e) => setForm({ ...form, severity: e.target.value })}
            >
              <option value="minor">Minor</option>
              <option value="moderate">Moderate</option>
              <option value="severe">Severe</option>
            </SelectInput>
          </FormField>
          {edit ? (
            <FormField label="Status" htmlFor="istatus">
              <SelectInput
                id="istatus"
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value })}
              >
                {injuryStatuses.map((item) => (
                  <option key={item.code} value={item.code}>
                    {item.label}
                  </option>
                ))}
              </SelectInput>
            </FormField>
          ) : null}
          <Button type="submit">Save</Button>
        </form>
      </Modal>
    </div>
  );
}

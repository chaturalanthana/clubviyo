import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, DataTable, FilterBar, SelectInput, StatusBadge, feedback } from '@cluberp/ui';
import { api, ApiClientError } from '../api.js';
import { itemsAsList } from '../list-response.js';
import { useListPaging } from '../use-list-paging.js';

type SquadDetail = {
  id: string;
  code: string;
  name: string;
  status: string;
};

type SquadPlayer = {
  id: string;
  code: string;
  firstName: string;
  lastName: string;
  positionId: string | null;
  positionName: string;
  squadId: string | null;
  squadName: string;
  phone: string | null;
  status: string;
};

type PositionOption = { id: string; name: string };

type SquadRosterResponse = {
  squad: SquadDetail;
  positions: PositionOption[];
  players: SquadPlayer[];
};

export function SquadRosterPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ['squad-roster', id],
    queryFn: () => api<SquadRosterResponse>(`/v1/squads/${id}`),
    enabled: Boolean(id),
  });

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [positionEdits, setPositionEdits] = useState<Record<string, string | null>>({});
  const [dirty, setDirty] = useState(false);

  const [search, setSearch] = useState('');
  const [applied, setApplied] = useState('');
  const [assignmentFilter, setAssignmentFilter] = useState<'all' | 'in_squad' | 'unassigned' | 'other'>('all');
  const [positionFilter, setPositionFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const { offset, setOffset, limit, setLimit } = useListPaging(25);

  const squad = query.data?.squad;
  const allPlayers = query.data?.players ?? [];
  const positionOptions = query.data?.positions ?? [];

  useEffect(() => {
    if (!query.data) return;
    const initial = new Set(
      query.data.players.filter((p) => p.squadId === query.data.squad.id).map((p) => p.id),
    );
    setSelected(initial);
    setPositionEdits({});
    setDirty(false);
  }, [query.data]);

  const positions = useMemo(
    () => positionOptions.map((item) => item.name),
    [positionOptions],
  );

  const filteredPlayers = useMemo(() => {
    const term = applied.trim().toLowerCase();
    return allPlayers.filter((row) => {
      if (term) {
        const hay = `${row.code} ${row.firstName} ${row.lastName} ${row.phone ?? ''} ${row.positionName}`.toLowerCase();
        if (!hay.includes(term)) return false;
      }
      if (statusFilter !== 'all' && row.status !== statusFilter) return false;
      if (positionFilter && row.positionName !== positionFilter) return false;
      if (assignmentFilter === 'in_squad' && !selected.has(row.id)) return false;
      if (assignmentFilter === 'unassigned' && (row.squadId !== null || selected.has(row.id))) return false;
      if (assignmentFilter === 'other' && (!row.squadId || row.squadId === squad?.id)) return false;
      return true;
    });
  }, [allPlayers, applied, statusFilter, positionFilter, assignmentFilter, selected, squad?.id]);

  const data = useMemo(() => itemsAsList(filteredPlayers, { limit, offset }), [filteredPlayers, limit, offset]);

  const allFilteredSelected =
    filteredPlayers.length > 0 && filteredPlayers.every((row) => selected.has(row.id));

  const togglePlayer = (playerId: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(playerId)) next.delete(playerId);
      else next.add(playerId);
      return next;
    });
    setDirty(true);
  };

  const toggleAllFiltered = () => {
    setSelected((current) => {
      const next = new Set(current);
      if (allFilteredSelected) {
        for (const row of filteredPlayers) next.delete(row.id);
      } else {
        for (const row of filteredPlayers) next.add(row.id);
      }
      return next;
    });
    setDirty(true);
  };

  const save = useMutation({
    mutationFn: () =>
      api(`/v1/squads/${id}/players`, {
        method: 'PUT',
        body: JSON.stringify({ playerIds: [...selected], positions: positionEdits }),
      }),
    onSuccess: () => {
      feedback.success('Squad players updated.');
      setDirty(false);
      void queryClient.invalidateQueries({ queryKey: ['squad-roster', id] });
      void queryClient.invalidateQueries({ queryKey: ['players'] });
    },
    onError: (err) => {
      feedback.error(err instanceof ApiClientError ? err.message : 'Could not update squad players.');
    },
  });

  return (
    <div className="space-y-4 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-line)] pb-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate('/rugby/squads')}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--color-line)] bg-white text-[var(--color-ink)] hover:bg-[var(--color-bg)]"
            aria-label="Back to squads"
            title="Back to squads"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4" aria-hidden>
              <path d="M19 12H5" />
              <path d="M12 19l-7-7 7-7" />
            </svg>
          </button>
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl font-bold tracking-tight text-[var(--color-ink)]">
                {squad ? `${squad.name} (${squad.code})` : 'Squad players'}
              </h1>
              {squad ? <StatusBadge status={squad.status} /> : null}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button type="button" variant="secondary" onClick={() => navigate('/rugby/squads')}>
            Back
          </Button>
          <Button type="button" disabled={!dirty || save.isPending} onClick={() => save.mutate()}>
            {save.isPending ? 'Saving...' : `Save players (${selected.size})`}
          </Button>
        </div>
      </div>

      <FilterBar
        search={search}
        onSearchChange={setSearch}
        placeholder="Search by code, name, phone, or position"
        onSubmit={() => {
          setOffset(0);
          setApplied(search);
        }}
        onReset={() => {
          setSearch('');
          setApplied('');
          setAssignmentFilter('all');
          setPositionFilter('');
          setStatusFilter('all');
          setOffset(0);
        }}
      >
        <SelectInput
          aria-label="Filter by squad assignment"
          value={assignmentFilter}
          onChange={(e) => {
            setAssignmentFilter(e.target.value as 'all' | 'in_squad' | 'unassigned' | 'other');
            setOffset(0);
          }}
        >
          <option value="all">All players</option>
          <option value="in_squad">In this squad</option>
          <option value="unassigned">Unassigned</option>
          <option value="other">Other squads</option>
        </SelectInput>
        <SelectInput
          aria-label="Filter by position"
          value={positionFilter}
          onChange={(e) => {
            setPositionFilter(e.target.value);
            setOffset(0);
          }}
        >
          <option value="">All positions</option>
          {positions.map((pos) => (
            <option key={pos} value={pos}>
              {pos}
            </option>
          ))}
        </SelectInput>
        <SelectInput
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value as 'all' | 'active' | 'inactive');
            setOffset(0);
          }}
        >
          <option value="all">All statuses</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
        </SelectInput>
      </FilterBar>

      <DataTable
        data={data}
        columnPicker={false}
        loading={query.isLoading}
        error={query.error instanceof Error ? query.error.message : undefined}
        emptyTitle="No players match"
        emptyDetail="Try clearing the search or filter options."
        onPageChange={setOffset}
        onLimitChange={setLimit}
        onRowClick={(row) => togglePlayer(row.id)}
        columns={[
          {
            id: 'select',
            header: '',
            className: 'w-12 text-center',
            headerClassName: 'w-12 text-center',
            cell: (row) => (
              <input
                type="checkbox"
                aria-label={`Select ${row.firstName} ${row.lastName}`}
                checked={selected.has(row.id)}
                onClick={(e) => e.stopPropagation()}
                onChange={() => togglePlayer(row.id)}
                className="h-4 w-4 cursor-pointer accent-[var(--color-ink)]"
              />
            ),
          },
          { id: 'code', header: 'Code', className: 'w-32 whitespace-nowrap', headerClassName: 'w-32', cell: (row) => row.code },
          {
            id: 'name',
            header: 'Player',
            cell: (row) => (
              <span className="font-medium text-[var(--color-ink)]">
                {row.firstName} {row.lastName}
              </span>
            ),
          },
          {
            id: 'position',
            header: 'Position',
            className: 'w-48',
            headerClassName: 'w-48',
            cell: (row) => {
              const currentPosId = row.id in positionEdits ? (positionEdits[row.id] ?? '') : (row.positionId ?? '');
              return (
                <SelectInput
                  aria-label={`Position for ${row.firstName} ${row.lastName}`}
                  value={currentPosId}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => {
                    setPositionEdits((prev) => ({ ...prev, [row.id]: e.target.value || null }));
                    setDirty(true);
                  }}
                >
                  <option value="">Unassigned</option>
                  {positionOptions.map((pos) => (
                    <option key={pos.id} value={pos.id}>
                      {pos.name}
                    </option>
                  ))}
                </SelectInput>
              );
            },
          },
          {
            id: 'squad',
            header: 'Current squad',
            className: 'w-44',
            headerClassName: 'w-44',
            cell: (row) =>
              selected.has(row.id) ? (
                <span className="font-semibold text-[var(--color-ink)]">{squad?.name ?? 'This squad'}</span>
              ) : row.squadName && row.squadId !== squad?.id ? (
                <span className="text-[var(--color-muted)]">{row.squadName}</span>
              ) : (
                <span className="text-[var(--color-muted)]">Unassigned</span>
              ),
          },
          { id: 'phone', header: 'Phone', className: 'w-36 whitespace-nowrap', headerClassName: 'w-36', cell: (row) => row.phone || '—' },
          {
            id: 'status',
            header: 'Status',
            className: 'w-28 whitespace-nowrap',
            headerClassName: 'w-28',
            cell: (row) => <StatusBadge status={row.status} />,
          },
        ]}
      />

      {filteredPlayers.length > 0 ? (
        <div className="flex items-center justify-between text-xs text-[var(--color-muted)]">
          <button
            type="button"
            onClick={toggleAllFiltered}
            className="font-semibold text-[var(--color-ink)] hover:underline"
          >
            {allFilteredSelected ? 'Unselect all filtered players' : `Select all ${filteredPlayers.length} filtered players`}
          </button>
          <span>{selected.size} selected</span>
        </div>
      ) : null}
    </div>
  );
}

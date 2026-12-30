import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ListResponse, UserListItem } from '@cluberp/shared';
import { Button, Modal, TextInput, feedback } from '@cluberp/ui';
import { api, ApiClientError } from '../api.js';
import { useAuth } from '../auth.js';

type PlayerOption = {
  id: string;
  firstName: string;
  lastName: string;
  squadId: string | null;
  jerseyNumber?: string | null;
};

type MatchSquadItem = { playerId: string; jerseyNumber: string | null };
type MatchRecorderItem = { userId: string; displayName: string; hasAccess: boolean };

export function MatchSetupModal({
  fixture,
  onClose,
}: {
  fixture: { id: string; squadId: string | null } | null;
  onClose: () => void;
}) {
  const auth = useAuth();
  const queryClient = useQueryClient();
  const canEdit = auth.can('fixtures.edit') || auth.can('performance.administer');
  const players = useQuery({
    queryKey: ['players-match', fixture?.squadId],
    queryFn: () => api<ListResponse<PlayerOption>>('/v1/players?limit=100&offset=0'),
    enabled: Boolean(fixture),
  });
  const squad = useQuery({
    queryKey: ['match-squad', fixture?.id],
    queryFn: () => api<{ items: MatchSquadItem[] }>(`/v1/fixtures/${fixture!.id}/squad`),
    enabled: Boolean(fixture),
  });
  const recorders = useQuery({
    queryKey: ['match-recorders', fixture?.id],
    queryFn: () => api<{ items: MatchRecorderItem[] }>(`/v1/fixtures/${fixture!.id}/recorders`),
    enabled: Boolean(fixture),
  });
  const users = useQuery({
    queryKey: ['users-recorders'],
    queryFn: () => api<ListResponse<UserListItem>>('/v1/users?limit=100&offset=0'),
    enabled: Boolean(fixture) && auth.can('users.view'),
  });
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [recorderIds, setRecorderIds] = useState<string[]>([]);

  const squadPlayers = useMemo(() => {
    const rows = players.data?.items ?? [];
    if (!fixture?.squadId) return rows;
    return rows.filter((player) => player.squadId === fixture.squadId);
  }, [players.data, fixture?.squadId]);

  useEffect(() => {
    if (!squad.data) return;
    const next: Record<string, string> = {};
    for (const item of squad.data.items) next[item.playerId] = item.jerseyNumber ?? '';
    setSelected(next);
  }, [squad.data]);

  useEffect(() => {
    if (!recorders.data) return;
    setRecorderIds(recorders.data.items.map((item) => item.userId));
  }, [recorders.data]);

  const recorderOptions = useMemo(() => {
    const clubUsers = (users.data?.items ?? []).map((user) => ({ id: user.id, label: `${user.displayName} (${user.email})` }));
    const listed = new Set(clubUsers.map((user) => user.id));
    const unlisted = (recorders.data?.items ?? [])
      .filter((item) => !listed.has(item.userId))
      .map((item) => ({ id: item.userId, label: item.hasAccess ? item.displayName : `${item.displayName} (no longer has access)` }));
    return [...unlisted, ...clubUsers];
  }, [users.data, recorders.data]);

  const saveSquad = useMutation({
    mutationFn: () =>
      api(`/v1/fixtures/${fixture!.id}/squad`, {
        method: 'PUT',
        body: JSON.stringify({
          players: Object.entries(selected).map(([playerId, jerseyNumber]) => ({
            playerId,
            jerseyNumber: jerseyNumber.trim() || null,
          })),
        }),
      }),
    onSuccess: () => {
      feedback.success('Match squad saved.');
      void queryClient.invalidateQueries({ queryKey: ['match-squad', fixture?.id] });
    },
    onError: (error) => {
      if (error instanceof ApiClientError) feedback.fromApi(error.body);
      else feedback.error('Could not save match squad.');
    },
  });

  const saveRecorders = useMutation({
    mutationFn: () =>
      api(`/v1/fixtures/${fixture!.id}/recorders`, {
        method: 'PUT',
        body: JSON.stringify({ userIds: recorderIds }),
      }),
    onSuccess: () => {
      feedback.success('Recorders saved.');
      void queryClient.invalidateQueries({ queryKey: ['match-recorders', fixture?.id] });
    },
    onError: (error) => {
      if (error instanceof ApiClientError) feedback.fromApi(error.body);
      else feedback.error('Could not save recorders.');
    },
  });

  return (
    <Modal open={Boolean(fixture)} title="Match squad and recorders" onOpenChange={(next) => !next && onClose()}>
      <div className="space-y-5">
        <section className="space-y-2">
          <h3 className="text-sm font-semibold text-[var(--color-ink)]">Squad</h3>
          <p className="text-xs text-[var(--color-muted)]">Select players and set the jersey number used on match day.</p>
          <div className="max-h-56 space-y-2 overflow-auto rounded-lg border border-[var(--color-line)] p-3">
            {squadPlayers.map((player) => {
              const checked = player.id in selected;
              return (
                <div key={player.id} className="flex items-center gap-3">
                  <label className="flex min-w-0 flex-1 items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={!canEdit}
                      onChange={(event) => {
                        setSelected((current) => {
                          const next = { ...current };
                          if (event.target.checked) next[player.id] = player.jerseyNumber ?? '';
                          else delete next[player.id];
                          return next;
                        });
                      }}
                    />
                    <span className="truncate">
                      {player.firstName} {player.lastName}
                    </span>
                  </label>
                  <TextInput
                    className="w-20"
                    placeholder="No."
                    disabled={!checked || !canEdit}
                    value={selected[player.id] ?? ''}
                    onChange={(event) => setSelected((current) => ({ ...current, [player.id]: event.target.value }))}
                  />
                </div>
              );
            })}
          </div>
          {canEdit ? (
            <Button type="button" onClick={() => saveSquad.mutate()} disabled={saveSquad.isPending}>
              Save squad
            </Button>
          ) : null}
        </section>
        <section className="space-y-2">
          <h3 className="text-sm font-semibold text-[var(--color-ink)]">Recorders</h3>
          <p className="text-xs text-[var(--color-muted)]">
            If any recorder is assigned, only those users can record match events. Leave empty to allow any permitted user.
          </p>
          {auth.can('users.view') ? (
            <div className="max-h-40 space-y-2 overflow-auto rounded-lg border border-[var(--color-line)] p-3">
              {recorderOptions.map((user) => (
                <label key={user.id} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    disabled={!canEdit}
                    checked={recorderIds.includes(user.id)}
                    onChange={(event) =>
                      setRecorderIds((current) =>
                        event.target.checked ? [...current, user.id] : current.filter((id) => id !== user.id),
                      )
                    }
                  />
                  {user.label}
                </label>
              ))}
            </div>
          ) : (
            <p className="text-sm text-[var(--color-muted)]">You need Users view access to pick recorders.</p>
          )}
          {canEdit ? (
            <Button type="button" onClick={() => saveRecorders.mutate()} disabled={saveRecorders.isPending}>
              Save recorders
            </Button>
          ) : null}
        </section>
      </div>
    </Modal>
  );
}

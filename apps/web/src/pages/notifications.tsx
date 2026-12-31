import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Button,
  DataTable,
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
import { ACTION_COLUMN_BASE, RowActionIcon, RowActions } from '../row-actions.js';
import { useListPaging } from '../use-list-paging.js';

type Template = { id: string; name: string; channel: string; subject: string | null; body: string; status: string };
type Outbox = { id: string; channel: string; recipient: string; status: string; subject: string | null };
type LogRow = { id: string; channel: string; recipient: string; status: string };

export function NotificationsPage() {
  const queryClient = useQueryClient();
  const templates = useQuery({
    queryKey: ['templates'],
    queryFn: () => api<{ items: Template[] }>('/v1/notifications/templates'),
  });
  const outbox = useQuery({
    queryKey: ['outbox'],
    queryFn: () => api<{ items: Outbox[] }>('/v1/notifications/outbox'),
  });
  const log = useQuery({
    queryKey: ['nlog'],
    queryFn: () => api<{ items: LogRow[] }>('/v1/notifications/log'),
  });
  const [search, setSearch] = useState('');
  const [applied, setApplied] = useState('');
  const [broadcastOpen, setBroadcastOpen] = useState(false);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [body, setBody] = useState('');
  const [channel, setChannel] = useState<'email' | 'sms'>('email');
  const [template, setTemplate] = useState({ name: '', channel: 'email' as 'email' | 'sms', subject: '', body: '' });
  const paging = useListPaging();
  const outboxPaging = useListPaging();
  const logPaging = useListPaging();

  const templateData = useMemo(
    () =>
      itemsAsList(templates.data?.items, {
        search: applied,
        match: (row, value) => `${row.name} ${row.channel}`.toLowerCase().includes(value),
        limit: paging.limit,
        offset: paging.offset,
      }),
    [templates.data, applied, paging.limit, paging.offset],
  );
  const outboxData = useMemo(
    () => itemsAsList(outbox.data?.items, { limit: outboxPaging.limit, offset: outboxPaging.offset }),
    [outbox.data, outboxPaging.limit, outboxPaging.offset],
  );
  const logData = useMemo(
    () => itemsAsList(log.data?.items, { limit: logPaging.limit, offset: logPaging.offset }),
    [log.data, logPaging.limit, logPaging.offset],
  );

  const broadcast = useMutation({
    mutationFn: () =>
      api('/v1/notifications/broadcast', {
        method: 'POST',
        body: JSON.stringify({ channel, audience: 'members', body, subject: 'ClubERP' }),
      }),
    onSuccess: (result) => {
      feedback.success(`Queued ${(result as { queued: number }).queued} messages.`);
      setBroadcastOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['outbox'] });
    },
  });
  const saveTemplate = useMutation({
    mutationFn: () =>
      api('/v1/notifications/templates', {
        method: 'POST',
        body: JSON.stringify(template),
      }),
    onSuccess: () => {
      feedback.success('Template created.');
      setTemplateOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['templates'] });
    },
  });
  const retry = useMutation({
    mutationFn: (id: string) => api(`/v1/notifications/outbox/${id}/retry`, { method: 'POST' }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['outbox'] }),
  });

  return (
    <div className="space-y-6">
      <PageHeader title="Notifications" />
      <FilterBar
        search={search}
        onSearchChange={setSearch}
        placeholder="Search templates"
        onSubmit={() => {
          paging.setOffset(0);
          setApplied(search);
        }}
        onReset={() => {
          setSearch('');
          setApplied('');
          paging.setOffset(0);
        }}
        actions={
          <>
            <Button variant="secondary" onClick={() => setBroadcastOpen(true)}>
              Broadcast
            </Button>
            <Button
              onClick={() => {
                setTemplate({ name: '', channel: 'email', subject: '', body: '' });
                setTemplateOpen(true);
              }}
            >
              New template
            </Button>
          </>
        }
      />
      <DataTable
        data={templateData}
        loading={templates.isLoading}
        onPageChange={paging.setOffset}
        onLimitChange={paging.setLimit}
        columns={[
          { id: 'name', header: 'Name', cell: (row) => row.name },
          { id: 'channel', header: 'Channel', cell: (row) => row.channel },
          { id: 'status', header: 'Status', cell: (row) => <StatusBadge status={row.status} /> },
        ]}
      />
      <PageHeader title="Outbox" />
      <DataTable
        data={outboxData}
        loading={outbox.isLoading}
        onPageChange={outboxPaging.setOffset}
        onLimitChange={outboxPaging.setLimit}
        columns={[
          { id: 'channel', header: 'Channel', cell: (row) => row.channel },
          { id: 'recipient', header: 'Recipient', cell: (row) => row.recipient },
          { id: 'status', header: 'Status', cell: (row) => <StatusBadge status={row.status} /> },
          {
            ...ACTION_COLUMN_BASE,
            cell: (row) =>
              row.status === 'failed' ? (
                <RowActions>
                  <RowActionIcon label="Retry" tone="brand" onClick={() => retry.mutate(row.id)}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden>
                      <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
                      <path d="M21 3v5h-5" />
                    </svg>
                  </RowActionIcon>
                </RowActions>
              ) : null,
          },
        ]}
      />
      <PageHeader title="Delivery log" />
      <DataTable
        data={logData}
        loading={log.isLoading}
        onPageChange={logPaging.setOffset}
        onLimitChange={logPaging.setLimit}
        columns={[
          { id: 'channel', header: 'Channel', cell: (row) => row.channel },
          { id: 'recipient', header: 'Recipient', cell: (row) => row.recipient },
          { id: 'status', header: 'Status', cell: (row) => <StatusBadge status={row.status} /> },
        ]}
      />
      <Modal open={broadcastOpen} title="Broadcast to members" onOpenChange={setBroadcastOpen}>
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            broadcast.mutate();
          }}
        >
          <FormField label="Channel" htmlFor="bchannel">
            <SelectInput id="bchannel" value={channel} onChange={(e) => setChannel(e.target.value as 'email' | 'sms')}>
              <option value="email">Email</option>
              <option value="sms">SMS</option>
            </SelectInput>
          </FormField>
          <FormField label="Message" htmlFor="bbody" required>
            <TextInput id="bbody" value={body} onChange={(e) => setBody(e.target.value)} />
          </FormField>
          <Button type="submit">Send</Button>
        </form>
      </Modal>
      <Modal open={templateOpen} title="New template" onOpenChange={setTemplateOpen}>
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            saveTemplate.mutate();
          }}
        >
          <FormField label="Name" htmlFor="tname" required>
            <TextInput id="tname" value={template.name} onChange={(e) => setTemplate({ ...template, name: e.target.value })} />
          </FormField>
          <FormField label="Channel" htmlFor="tchannel">
            <SelectInput
              id="tchannel"
              value={template.channel}
              onChange={(e) => setTemplate({ ...template, channel: e.target.value as 'email' | 'sms' })}
            >
              <option value="email">Email</option>
              <option value="sms">SMS</option>
            </SelectInput>
          </FormField>
          <FormField label="Subject" htmlFor="tsubject">
            <TextInput
              id="tsubject"
              value={template.subject}
              onChange={(e) => setTemplate({ ...template, subject: e.target.value })}
            />
          </FormField>
          <FormField label="Body" htmlFor="tbody" required>
            <TextInput id="tbody" value={template.body} onChange={(e) => setTemplate({ ...template, body: e.target.value })} />
          </FormField>
          <Button type="submit">Save</Button>
        </form>
      </Modal>
    </div>
  );
}

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ListResponse } from '@cluberp/shared';
import { Button, DataTable, DateInput, FilterBar, FormField, Modal, MoneyText, PageHeader, SelectInput, StatusBadge, TextInput, feedback } from '@cluberp/ui';
import { api, ApiClientError } from '../api.js';
import { DocumentShareModal, type ShareablePdfDocument, type ShareablePdfTab } from '../components/document-share-modal.js';
import {
  renderDocumentPdf,
  resolveTemplate,
  resolveTokens,
  type CustomDocumentTemplate,
  type DocumentData,
  type DocumentKind,
  type SavedTemplates,
} from '../lib/document-templates.js';
import {
  ACTION_COLUMN_BASE,
  EmailActionButton,
  PrintActionButton,
  RowActions,
} from '../row-actions.js';
import { useListPaging } from '../use-list-paging.js';

type IncomeRow = {
  id: string;
  receiptNumber: string;
  source: string;
  memberId?: string | null;
  categoryId?: string | null;
  paymentMethodId?: string | null;
  amount: string;
  receivedOn: string;
  status: string;
  notes?: string | null;
};
type ExpenseRow = {
  id: string;
  voucherNumber: string;
  payee: string;
  categoryId?: string | null;
  paymentMethodId?: string | null;
  playerId?: string | null;
  staffId?: string | null;
  amount: string;
  incurredOn: string;
  status: string;
  notes?: string | null;
};

type ClubSettingsLite = {
  name?: string | null;
  legalName?: string | null;
  baseCurrency?: string | null;
  currency?: string | null;
  email?: string | null;
  mobile?: string | null;
  addressLine1?: string | null;
  city?: string | null;
  country?: string | null;
  logoData?: string | null;
};

function clubDocumentBase(club: ClubSettingsLite | null | undefined) {
  return {
    clubName: club?.legalName?.trim() || club?.name?.trim() || 'ClubViYo',
    clubAddress: [club?.addressLine1, club?.city, club?.country].map((s) => s?.trim()).filter(Boolean).join(', '),
    clubPhone: club?.mobile?.trim() ?? '',
    clubEmail: club?.email?.trim() ?? '',
    logoData: club?.logoData ?? null,
    currency: (club?.baseCurrency?.trim() || club?.currency?.trim() || 'LKR').toUpperCase(),
  };
}

function clubCcEmail(club: ClubSettingsLite | null | undefined, toEmail?: string) {
  const email = club?.email?.trim();
  if (!email) return undefined;
  if (toEmail && email.toLowerCase() === toEmail.trim().toLowerCase()) return undefined;
  return email;
}

function emailSignature(club: ClubSettingsLite | null | undefined) {
  const base = clubDocumentBase(club);
  return [base.clubName, base.clubPhone, base.clubEmail].filter(Boolean).join('\n');
}

function financeEmailLines(rows: Array<[string, string | null | undefined]>) {
  return rows
    .filter(([, value]) => Boolean(value?.trim()))
    .map(([label, value]) => `${label}: ${value!.trim()}`)
    .join('\n');
}

function shareableFromTemplate(
  templates: SavedTemplates | undefined,
  kind: DocumentKind,
  data: DocumentData,
  meta: { title: string; filename: string; subject: string; body: string; whatsapp: string; toEmail?: string; ccEmail?: string },
): ShareablePdfDocument {
  const blob = renderDocumentPdf(resolveTemplate(templates, kind), data);
  return {
    title: meta.title,
    filename: meta.filename,
    blob,
    blobUrl: URL.createObjectURL(blob),
    toEmail: meta.toEmail,
    ccEmail: meta.ccEmail,
    defaultSubject: meta.subject,
    defaultBody: meta.body,
    whatsappMessage: meta.whatsapp,
  };
}

function buildFinancePdfDocument(input: {
  kind: 'income' | 'expense';
  number: string;
  partyLabel: string;
  partyValue: string;
  amount: string;
  date: string;
  method?: string | null;
  purpose?: string | null;
  notes?: string | null;
  toEmail?: string;
  club?: ClubSettingsLite | null;
  templates?: SavedTemplates;
}): ShareablePdfDocument {
  const isIncome = input.kind === 'income';
  const data: DocumentData = {
    ...clubDocumentBase(input.club),
    number: input.number,
    date: input.date,
    partyLabel: input.partyLabel,
    partyName: input.partyValue,
    amount: input.amount,
    method: input.method ?? '',
    purpose: input.purpose ?? '',
    notes: input.notes ?? '',
  };
  const tokens = resolveTokens(data);
  const amount = tokens.amount;
  const clubName = tokens.clubName;
  const title = isIncome ? `Payment Receipt ${input.number}` : `Payment Voucher ${input.number}`;
  const details = financeEmailLines([
    [isIncome ? 'Receipt number' : 'Voucher number', input.number],
    [isIncome ? 'Date received' : 'Date', input.date],
    [isIncome ? 'Received from' : 'Paid to', input.partyValue],
    ['Amount', amount],
    ['Payment method', input.method],
    ['Purpose', input.purpose],
    ['Notes', input.notes],
  ]);
  const body = isIncome
    ? [
        `Dear ${input.partyValue},`,
        '',
        `Thank you for your payment to ${clubName}. This email confirms that we have received the amount below. The official payment receipt is attached for your records.`,
        '',
        details,
        '',
        `If you have any questions about this payment, please contact ${clubName}.`,
        '',
        'Kind regards,',
        emailSignature(input.club),
      ].join('\n')
    : [
        `Dear ${input.partyValue},`,
        '',
        `Please find attached the payment voucher issued by ${clubName} for the payment recorded below.`,
        '',
        details,
        '',
        `If you have any questions about this payment, please contact ${clubName}.`,
        '',
        'Kind regards,',
        emailSignature(input.club),
      ].join('\n');
  return shareableFromTemplate(input.templates, isIncome ? 'receipt' : 'voucher', data, {
    title,
    filename: `${input.number}.pdf`,
    toEmail: input.toEmail,
    ccEmail: clubCcEmail(input.club, input.toEmail),
    subject: isIncome
      ? `Payment receipt ${input.number} from ${clubName}`
      : `Payment voucher ${input.number} from ${clubName}`,
    body,
    whatsapp: isIncome
      ? `Please find payment receipt ${input.number} from ${clubName} for ${input.partyValue} (${amount}, dated ${input.date}).`
      : `Please find payment voucher ${input.number} from ${clubName} for ${input.partyValue} (${amount}, dated ${input.date}).`,
  });
}

function buildCustomIncomePdfDocument(input: {
  customDoc: CustomDocumentTemplate;
  number: string;
  partyValue: string;
  amount: string;
  date: string;
  method?: string | null;
  purpose?: string | null;
  notes?: string | null;
  toEmail?: string;
  club?: ClubSettingsLite | null;
}): ShareablePdfDocument {
  const data: DocumentData = {
    ...clubDocumentBase(input.club),
    number: input.number,
    date: input.date,
    partyLabel: 'Name',
    partyName: input.partyValue,
    amount: input.amount,
    method: input.method ?? '',
    purpose: input.purpose?.trim() || 'Contribution',
    notes: input.notes ?? '',
  };
  const tokens = resolveTokens(data);
  const slug = input.customDoc.name.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'Document';
  const blob = renderDocumentPdf(input.customDoc.template, data);
  const details = financeEmailLines([
    ['Reference', input.number],
    ['Date', input.date],
    ['Name', input.partyValue],
    ['Amount', tokens.amount],
    ['Payment method', input.method],
    ['Purpose', input.purpose?.trim() || 'Contribution'],
    ['Notes', input.notes],
  ]);
  return {
    title: `${input.customDoc.name} — ${input.partyValue}`,
    filename: `${slug}-${input.number}.pdf`,
    blob,
    blobUrl: URL.createObjectURL(blob),
    toEmail: input.toEmail,
    ccEmail: clubCcEmail(input.club, input.toEmail),
    defaultSubject: `${input.customDoc.name} ${input.number} from ${tokens.clubName}`,
    defaultBody: [
      `Dear ${input.partyValue},`,
      '',
      `Please find attached ${input.customDoc.name} from ${tokens.clubName}.`,
      '',
      details,
      '',
      'Kind regards,',
      emailSignature(input.club),
    ].join('\n'),
    whatsappMessage: `Please find ${input.customDoc.name} from ${tokens.clubName} for ${input.partyValue} (${tokens.amount}).`,
  };
}

export function IncomePage() {
  const { offset, setOffset, limit, setLimit } = useListPaging();
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState('');
  const [amount, setAmount] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [memberId, setMemberId] = useState('');
  const [paymentMethodId, setPaymentMethodId] = useState('');
  const [chequeNumber, setChequeNumber] = useState('');
  const [bankName, setBankName] = useState('');
  const [chequeDate, setChequeDate] = useState('');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [cardLast4, setCardLast4] = useState('');
  const [receivedOn, setReceivedOn] = useState(() => new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState('');
  const queryClient = useQueryClient();
  const categories = useQuery({
    queryKey: ['income-categories'],
    queryFn: () => api<ListResponse<{ id: string; name: string }>>('/v1/income-categories?limit=100&offset=0'),
  });
  const members = useQuery({
    queryKey: ['members-select'],
    queryFn: () =>
      api<ListResponse<{ id: string; code: string; firstName: string; lastName: string; email?: string | null }>>(
        '/v1/members?limit=100&offset=0',
      ),
  });
  const clubSettings = useQuery({
    queryKey: ['club-settings'],
    queryFn: () => api<ClubSettingsLite>('/v1/settings/club'),
    staleTime: 60_000,
  });
  const documentTemplates = useQuery({
    queryKey: ['document-templates'],
    queryFn: () => api<SavedTemplates>('/v1/settings/document-templates'),
    staleTime: 60_000,
  });
  const paymentMethods = useQuery({
    queryKey: ['payment-methods'],
    queryFn: () => api<ListResponse<{ id: string; name: string }>>('/v1/payment-methods?limit=100&offset=0'),
  });
  const query = useQuery({
    queryKey: ['income', offset, limit],
    queryFn: () => api<ListResponse<IncomeRow>>(`/v1/income?limit=${limit}&offset=${offset}`),
  });
  const selectedPaymentMethod = (paymentMethods.data?.items ?? []).find((pm) => pm.id === paymentMethodId);
  const pmName = (selectedPaymentMethod?.name ?? '').toLowerCase();
  const pmKind = !pmName
    ? 'none'
    : pmName.includes('cheque') || pmName.includes('check')
      ? 'cheque'
      : pmName.includes('bank') || pmName.includes('transfer') || pmName.includes('deposit') || pmName.includes('online')
        ? 'bank'
        : pmName.includes('card') || pmName.includes('credit') || pmName.includes('debit') || pmName.includes('pos')
          ? 'card'
          : pmName.includes('cash')
            ? 'cash'
            : 'other';

  const resetForm = () => {
    setSource('');
    setAmount('');
    setCategoryId('');
    setMemberId('');
    setPaymentMethodId('');
    setChequeNumber('');
    setBankName('');
    setChequeDate('');
    setReferenceNumber('');
    setCardLast4('');
    setReceivedOn(new Date().toISOString().slice(0, 10));
    setNotes('');
  };
  const create = useMutation({
    mutationFn: (_emailAfterSave: boolean) => {
      const detailParts: string[] = [];
      if (pmKind === 'cheque') {
        if (chequeNumber.trim()) detailParts.push(`Cheque #: ${chequeNumber.trim()}`);
        if (bankName.trim()) detailParts.push(`Bank: ${bankName.trim()}`);
        if (chequeDate) detailParts.push(`Cheque date: ${chequeDate}`);
      } else if (pmKind === 'bank') {
        if (bankName.trim()) detailParts.push(`Bank: ${bankName.trim()}`);
        if (referenceNumber.trim()) detailParts.push(`Ref #: ${referenceNumber.trim()}`);
      } else if (pmKind === 'card') {
        if (referenceNumber.trim()) detailParts.push(`Ref #: ${referenceNumber.trim()}`);
        if (cardLast4.trim()) detailParts.push(`Card: ****${cardLast4.trim()}`);
      } else if (pmKind === 'other') {
        if (referenceNumber.trim()) detailParts.push(`Ref #: ${referenceNumber.trim()}`);
      }
      if (notes.trim()) detailParts.push(notes.trim());

      return api<IncomeRow>('/v1/income', {
        method: 'POST',
        body: JSON.stringify({
          categoryId: categoryId || categories.data?.items[0]?.id,
          source: source.trim(),
          memberId: memberId || null,
          amount: amount || '0.00',
          receivedOn: receivedOn || new Date().toISOString().slice(0, 10),
          paymentMethodId: paymentMethodId || null,
          notes: detailParts.length ? detailParts.join(' | ') : null,
        }),
      });
    },
    onSuccess: (row, emailAfterSave) => {
      feedback.success('Income recorded.');
      resetForm();
      setOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['income'] });
      if (emailAfterSave) openReceipt(row, 'email');
    },
    onError: (error) => {
      if (error instanceof ApiClientError) feedback.fromApi(error.body);
      else feedback.error('Could not record income.');
    },
  });

  const [shareTabs, setShareTabs] = useState<ShareablePdfTab[] | null>(null);
  const [shareView, setShareView] = useState<'preview' | 'email'>('preview');

  useEffect(() => {
    return () => {
      if (shareTabs) {
        for (const tab of shareTabs) URL.revokeObjectURL(tab.document.blobUrl);
      }
    };
  }, [shareTabs]);

  const openReceipt = (row: IncomeRow, view: 'preview' | 'email') => {
    const method = (paymentMethods.data?.items ?? []).find((pm) => pm.id === row.paymentMethodId)?.name ?? null;
    const purpose = (categories.data?.items ?? []).find((c) => c.id === row.categoryId)?.name ?? null;
    const memberList = members.data?.items ?? [];
    const matchedMember =
      (row.memberId ? memberList.find((m) => m.id === row.memberId) : undefined) ??
      memberList.find((m) => row.source.includes(`(${m.code})`));
    const toEmail = matchedMember?.email?.trim() || undefined;
    const receiptDoc = buildFinancePdfDocument({
      kind: 'income',
      number: row.receiptNumber,
      partyLabel: 'Name',
      partyValue: row.source,
      amount: row.amount,
      date: row.receivedOn,
      method,
      purpose,
      notes: row.notes,
      toEmail,
      club: clubSettings.data,
      templates: documentTemplates.data,
    });
    const customTabs: ShareablePdfTab[] = (documentTemplates.data?.custom ?? []).map((customDoc) => ({
      key: `custom-${customDoc.id}`,
      label: customDoc.name,
      document: buildCustomIncomePdfDocument({
        customDoc,
        number: row.receiptNumber,
        partyValue: row.source,
        amount: row.amount,
        date: row.receivedOn,
        method,
        purpose,
        notes: row.notes,
        toEmail,
        club: clubSettings.data,
      }),
    }));
    setShareView(view);
    setShareTabs([{ key: 'receipt', label: 'Receipt', document: receiptDoc }, ...customTabs]);
  };

  return (
    <div>
      <PageHeader title="Income" />
      <FilterBar search="" onSearchChange={() => undefined} placeholder="Income" onSubmit={() => undefined} onReset={() => undefined} actions={<Button onClick={() => setOpen(true)}>New</Button>} />
      <DataTable
        data={query.data}
        loading={query.isLoading}
        onPageChange={setOffset}
        onLimitChange={setLimit}
        columns={[
          { id: 'receipt', header: 'Receipt', cell: (row) => row.receiptNumber },
          { id: 'source', header: 'Source', cell: (row) => row.source },
          { id: 'amount', header: 'Amount', cell: (row) => <MoneyText value={row.amount} /> },
          { id: 'date', header: 'Date', cell: (row) => row.receivedOn },
          {
            ...ACTION_COLUMN_BASE,
            cell: (row) => (
              <RowActions>
                <PrintActionButton onClick={() => openReceipt(row, 'preview')} />
                <EmailActionButton onClick={() => openReceipt(row, 'email')} />
              </RowActions>
            ),
          },
        ]}
      />
      <DocumentShareModal
        open={Boolean(shareTabs)}
        tabs={shareTabs ?? undefined}
        initialView={shareView}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setShareTabs(null);
        }}
      />
      <Modal open={open} title="New income" onOpenChange={setOpen} className="w-[min(680px,94vw)]">
        <form
          className="space-y-5"
          onSubmit={(event) => {
            event.preventDefault();
            create.mutate(true);
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Category" htmlFor="icat" required>
              <SelectInput id="icat" value={categoryId || categories.data?.items[0]?.id || ''} onChange={(e) => setCategoryId(e.target.value)}>
                {(categories.data?.items ?? []).map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </SelectInput>
            </FormField>
            <FormField label="Received on" htmlFor="idate" required>
              <DateInput id="idate" value={receivedOn} onChange={(e) => setReceivedOn(e.target.value)} />
            </FormField>
          </div>

          <FormField label="Member account" htmlFor="imember">
            <SelectInput
              id="imember"
              value={memberId}
              onChange={(e) => {
                const nextId = e.target.value;
                setMemberId(nextId);
                if (nextId && !source.trim()) {
                  const found = (members.data?.items ?? []).find((m) => m.id === nextId);
                  if (found) setSource(`${found.firstName} ${found.lastName} (${found.code})`.trim());
                }
              }}
            >
              <option value="">None (non-member income)</option>
              {(members.data?.items ?? []).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.firstName} {m.lastName} ({m.code})
                </option>
              ))}
            </SelectInput>
          </FormField>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Source" htmlFor="source" required>
              <TextInput
                id="source"
                required
                placeholder="e.g. Sponsorship, Donation, Member fee"
                value={source}
                onChange={(e) => setSource(e.target.value)}
              />
            </FormField>
            <FormField label="Amount" htmlFor="amount" required>
              <TextInput
                id="amount"
                required
                inputMode="decimal"
                placeholder="0.00"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </FormField>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Payment method" htmlFor="ipm">
              <SelectInput
                id="ipm"
                value={paymentMethodId}
                onChange={(e) => {
                  setPaymentMethodId(e.target.value);
                  setChequeNumber('');
                  setBankName('');
                  setChequeDate('');
                  setReferenceNumber('');
                  setCardLast4('');
                }}
              >
                <option value="">Select method</option>
                {(paymentMethods.data?.items ?? []).map((pm) => (
                  <option key={pm.id} value={pm.id}>
                    {pm.name}
                  </option>
                ))}
              </SelectInput>
            </FormField>
            <FormField label="Notes" htmlFor="inotes">
              <TextInput
                id="inotes"
                placeholder="Remarks"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </FormField>
          </div>

          {pmKind === 'cheque' ? (
            <div className="grid gap-4 rounded-xl border border-[var(--color-line)] bg-[var(--color-bg)] p-4 sm:grid-cols-3">
              <FormField label="Cheque number" htmlFor="ichq">
                <TextInput
                  id="ichq"
                  placeholder="e.g. 004512"
                  value={chequeNumber}
                  onChange={(e) => setChequeNumber(e.target.value)}
                />
              </FormField>
              <FormField label="Bank name" htmlFor="ibank">
                <TextInput
                  id="ibank"
                  placeholder="e.g. Commercial Bank"
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                />
              </FormField>
              <FormField label="Cheque date" htmlFor="ichqdate">
                <DateInput id="ichqdate" value={chequeDate} onChange={(e) => setChequeDate(e.target.value)} />
              </FormField>
            </div>
          ) : null}

          {pmKind === 'bank' ? (
            <div className="grid gap-4 rounded-xl border border-[var(--color-line)] bg-[var(--color-bg)] p-4 sm:grid-cols-2">
              <FormField label="Bank name" htmlFor="ibank">
                <TextInput
                  id="ibank"
                  placeholder="e.g. Sampath Bank"
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                />
              </FormField>
              <FormField label="Reference number" htmlFor="iref">
                <TextInput
                  id="iref"
                  placeholder="Transfer / deposit ref"
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                />
              </FormField>
            </div>
          ) : null}

          {pmKind === 'card' ? (
            <div className="grid gap-4 rounded-xl border border-[var(--color-line)] bg-[var(--color-bg)] p-4 sm:grid-cols-2">
              <FormField label="Reference / approval code" htmlFor="iref">
                <TextInput
                  id="iref"
                  placeholder="Approval or slip ref"
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                />
              </FormField>
              <FormField label="Card last 4 digits" htmlFor="icard4">
                <TextInput
                  id="icard4"
                  inputMode="numeric"
                  maxLength={4}
                  placeholder="1234"
                  value={cardLast4}
                  onChange={(e) => setCardLast4(e.target.value.replace(/\D/g, ''))}
                />
              </FormField>
            </div>
          ) : null}

          {pmKind === 'other' ? (
            <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-bg)] p-4">
              <FormField label="Reference number" htmlFor="iref">
                <TextInput
                  id="iref"
                  placeholder="Transaction reference"
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                />
              </FormField>
            </div>
          ) : null}

          <div className="flex justify-end gap-2 border-t border-[var(--color-line)] pt-4">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={create.isPending}
              onClick={(event) => {
                if (!event.currentTarget.form?.reportValidity()) return;
                create.mutate(false);
              }}
            >
              Record income
            </Button>
            <Button type="submit" disabled={create.isPending}>
              {create.isPending ? 'Saving...' : 'Record & email receipt'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export function ExpensesPage() {
  const { offset, setOffset, limit, setLimit } = useListPaging();
  const [open, setOpen] = useState(false);
  const [payeeType, setPayeeType] = useState<'payee' | 'player' | 'staff'>('payee');
  const [payee, setPayee] = useState('');
  const [amount, setAmount] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [playerId, setPlayerId] = useState('');
  const [staffId, setStaffId] = useState('');
  const [incurredOn, setIncurredOn] = useState(() => new Date().toISOString().slice(0, 10));
  const [paymentMethodId, setPaymentMethodId] = useState('');
  const [chequeNumber, setChequeNumber] = useState('');
  const [bankName, setBankName] = useState('');
  const [chequeDate, setChequeDate] = useState('');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [cardLast4, setCardLast4] = useState('');
  const [notes, setNotes] = useState('');
  const queryClient = useQueryClient();
  const categories = useQuery({
    queryKey: ['expense-categories'],
    queryFn: () => api<ListResponse<{ id: string; name: string }>>('/v1/expense-categories?limit=100&offset=0'),
  });
  const clubSettings = useQuery({
    queryKey: ['club-settings'],
    queryFn: () => api<ClubSettingsLite>('/v1/settings/club'),
    staleTime: 60_000,
  });
  const documentTemplates = useQuery({
    queryKey: ['document-templates'],
    queryFn: () => api<SavedTemplates>('/v1/settings/document-templates'),
    staleTime: 60_000,
  });
  const paymentMethods = useQuery({
    queryKey: ['payment-methods'],
    queryFn: () => api<ListResponse<{ id: string; name: string }>>('/v1/payment-methods?limit=100&offset=0'),
  });
  const players = useQuery({
    queryKey: ['players-select'],
    queryFn: () =>
      api<ListResponse<{ id: string; code: string; firstName: string; lastName: string; email?: string | null; guardianEmail?: string | null }>>(
        '/v1/players?limit=100&offset=0',
      ),
  });
  const staffMembers = useQuery({
    queryKey: ['staff-select'],
    queryFn: () =>
      api<{ items: { id: string; code: string; firstName: string; lastName: string; email?: string | null }[] }>('/v1/staff'),
  });
  const query = useQuery({
    queryKey: ['expenses', offset, limit],
    queryFn: () => api<ListResponse<ExpenseRow>>(`/v1/expenses?limit=${limit}&offset=${offset}`),
  });
  const selectedPaymentMethod = (paymentMethods.data?.items ?? []).find((pm) => pm.id === paymentMethodId);
  const pmName = (selectedPaymentMethod?.name ?? '').toLowerCase();
  const pmKind = !pmName
    ? 'none'
    : pmName.includes('cheque') || pmName.includes('check')
      ? 'cheque'
      : pmName.includes('bank') || pmName.includes('transfer') || pmName.includes('deposit') || pmName.includes('online')
        ? 'bank'
        : pmName.includes('card') || pmName.includes('credit') || pmName.includes('debit') || pmName.includes('pos')
          ? 'card'
          : pmName.includes('cash')
            ? 'cash'
            : 'other';

  const resetForm = () => {
    setPayeeType('payee');
    setPayee('');
    setAmount('');
    setCategoryId('');
    setPlayerId('');
    setStaffId('');
    setIncurredOn(new Date().toISOString().slice(0, 10));
    setPaymentMethodId('');
    setChequeNumber('');
    setBankName('');
    setChequeDate('');
    setReferenceNumber('');
    setCardLast4('');
    setNotes('');
  };
  const create = useMutation({
    mutationFn: (_emailAfterSave: boolean) => {
      const detailParts: string[] = [];
      if (pmKind === 'cheque') {
        if (chequeNumber.trim()) detailParts.push(`Cheque #: ${chequeNumber.trim()}`);
        if (bankName.trim()) detailParts.push(`Bank: ${bankName.trim()}`);
        if (chequeDate) detailParts.push(`Cheque date: ${chequeDate}`);
      } else if (pmKind === 'bank') {
        if (bankName.trim()) detailParts.push(`Bank: ${bankName.trim()}`);
        if (referenceNumber.trim()) detailParts.push(`Ref #: ${referenceNumber.trim()}`);
      } else if (pmKind === 'card') {
        if (referenceNumber.trim()) detailParts.push(`Ref #: ${referenceNumber.trim()}`);
        if (cardLast4.trim()) detailParts.push(`Card: ****${cardLast4.trim()}`);
      } else if (pmKind === 'other') {
        if (referenceNumber.trim()) detailParts.push(`Ref #: ${referenceNumber.trim()}`);
      }
      if (notes.trim()) detailParts.push(notes.trim());

      let resolvedPayee = payee.trim();
      if (payeeType === 'player') {
        const found = (players.data?.items ?? []).find((p) => p.id === playerId);
        resolvedPayee = found ? `${found.firstName} ${found.lastName} (${found.code})`.trim() : resolvedPayee;
      } else if (payeeType === 'staff') {
        const found = (staffMembers.data?.items ?? []).find((s) => s.id === staffId);
        resolvedPayee = found ? `${found.firstName} ${found.lastName} (${found.code})`.trim() : resolvedPayee;
      }

      return api<ExpenseRow>('/v1/expenses', {
        method: 'POST',
        body: JSON.stringify({
          categoryId: categoryId || categories.data?.items[0]?.id,
          payee: resolvedPayee,
          playerId: payeeType === 'player' ? playerId || null : null,
          staffId: payeeType === 'staff' ? staffId || null : null,
          amount: amount || '0.00',
          incurredOn: incurredOn || new Date().toISOString().slice(0, 10),
          paymentMethodId: paymentMethodId || null,
          notes: detailParts.length ? detailParts.join(' | ') : null,
        }),
      });
    },
    onSuccess: (row, emailAfterSave) => {
      feedback.success('Expense recorded.');
      resetForm();
      setOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['expenses'] });
      if (emailAfterSave) openVoucher(row, 'email');
    },
    onError: (error) => {
      if (error instanceof ApiClientError) feedback.fromApi(error.body);
      else feedback.error('Could not record expense.');
    },
  });
  const [shareDoc, setShareDoc] = useState<ShareablePdfDocument | null>(null);
  const [shareView, setShareView] = useState<'preview' | 'email'>('preview');

  useEffect(() => {
    return () => {
      if (shareDoc) URL.revokeObjectURL(shareDoc.blobUrl);
    };
  }, [shareDoc]);

  const openVoucher = (row: ExpenseRow, view: 'preview' | 'email') => {
    const method = (paymentMethods.data?.items ?? []).find((pm) => pm.id === row.paymentMethodId)?.name ?? null;
    const purpose = (categories.data?.items ?? []).find((c) => c.id === row.categoryId)?.name ?? null;
    const player = row.playerId ? (players.data?.items ?? []).find((item) => item.id === row.playerId) : undefined;
    const staffMember = row.staffId ? (staffMembers.data?.items ?? []).find((item) => item.id === row.staffId) : undefined;
    const toEmail = player?.email?.trim() || player?.guardianEmail?.trim() || staffMember?.email?.trim() || undefined;
    const next = buildFinancePdfDocument({
      kind: 'expense',
      number: row.voucherNumber,
      partyLabel: 'Payee',
      partyValue: row.payee,
      amount: row.amount,
      date: row.incurredOn,
      method,
      purpose,
      notes: row.notes,
      toEmail,
      club: clubSettings.data,
      templates: documentTemplates.data,
    });
    setShareView(view);
    setShareDoc(next);
  };

  return (
    <div>
      <PageHeader title="Expenses" />
      <FilterBar search="" onSearchChange={() => undefined} placeholder="Expenses" onSubmit={() => undefined} onReset={() => undefined} actions={<Button onClick={() => setOpen(true)}>New</Button>} />
      <DataTable
        data={query.data}
        loading={query.isLoading}
        onPageChange={setOffset}
        onLimitChange={setLimit}
        columns={[
          { id: 'voucher', header: 'Voucher', className: 'w-32 whitespace-nowrap', headerClassName: 'w-32', cell: (row) => row.voucherNumber },
          { id: 'payee', header: 'Payee', cell: (row) => row.payee },
          { id: 'amount', header: 'Amount', align: 'right', className: 'w-36 whitespace-nowrap', headerClassName: 'w-36 text-right', cell: (row) => <MoneyText value={row.amount} /> },
          { id: 'status', header: 'Status', className: 'w-32 whitespace-nowrap', headerClassName: 'w-32', cell: (row) => <StatusBadge status={row.status} /> },
          {
            ...ACTION_COLUMN_BASE,
            cell: (row) => (
              <RowActions>
                <PrintActionButton onClick={() => openVoucher(row, 'preview')} />
                <EmailActionButton onClick={() => openVoucher(row, 'email')} />
              </RowActions>
            ),
          },
        ]}
      />
      <DocumentShareModal
        open={Boolean(shareDoc)}
        document={shareDoc}
        initialView={shareView}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setShareDoc(null);
        }}
      />
      <Modal open={open} title="New expense" onOpenChange={setOpen} className="w-[min(680px,94vw)]">
        <form
          className="space-y-5"
          onSubmit={(event) => {
            event.preventDefault();
            create.mutate(true);
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Category" htmlFor="ecat" required>
              <SelectInput
                id="ecat"
                value={categoryId || categories.data?.items[0]?.id || ''}
                onChange={(e) => setCategoryId(e.target.value)}
              >
                {(categories.data?.items ?? []).map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </SelectInput>
            </FormField>
            <FormField label="Incurred on" htmlFor="edate" required>
              <DateInput id="edate" value={incurredOn} onChange={(e) => setIncurredOn(e.target.value)} />
            </FormField>
          </div>

          <div className="flex flex-col items-start gap-2">
            <span className="text-sm font-medium leading-none text-[var(--color-ink)]">Pay to</span>
            <div className="inline-grid h-10 grid-cols-3 gap-1 rounded-[var(--radius-sm)] border border-[var(--color-line)] bg-[var(--color-bg)] p-1">
              {(
                [
                  { key: 'payee', label: 'Payee' },
                  { key: 'player', label: 'Player' },
                  { key: 'staff', label: 'Staff' },
                ] as const
              ).map((tab) => {
                const active = payeeType === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => {
                      setPayeeType(tab.key);
                      if (tab.key !== 'player') setPlayerId('');
                      if (tab.key !== 'staff') setStaffId('');
                    }}
                    className={`rounded-md px-5 text-sm font-semibold transition-colors ${
                      active
                        ? 'bg-[var(--color-ink)] text-white'
                        : 'text-[var(--color-muted)] hover:text-[var(--color-ink)]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            {payeeType === 'payee' ? (
              <FormField label="Payee" htmlFor="payee" required>
                <TextInput
                  id="payee"
                  required
                  placeholder="Vendor, supplier, or person"
                  value={payee}
                  onChange={(e) => setPayee(e.target.value)}
                />
              </FormField>
            ) : null}
            {payeeType === 'player' ? (
              <FormField label="Player" htmlFor="eplayer" required>
                <SelectInput id="eplayer" value={playerId} onChange={(e) => setPlayerId(e.target.value)}>
                  <option value="">Select player</option>
                  {(players.data?.items ?? []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.firstName} {p.lastName} ({p.code})
                    </option>
                  ))}
                </SelectInput>
              </FormField>
            ) : null}
            {payeeType === 'staff' ? (
              <FormField label="Staff" htmlFor="estaff" required>
                <SelectInput id="estaff" value={staffId} onChange={(e) => setStaffId(e.target.value)}>
                  <option value="">Select staff</option>
                  {(staffMembers.data?.items ?? []).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.firstName} {s.lastName} ({s.code})
                    </option>
                  ))}
                </SelectInput>
              </FormField>
            ) : null}
            <FormField label="Amount" htmlFor="eamount" required>
              <TextInput
                id="eamount"
                required
                inputMode="decimal"
                placeholder="0.00"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </FormField>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Payment method" htmlFor="epm">
              <SelectInput
                id="epm"
                value={paymentMethodId}
                onChange={(e) => {
                  setPaymentMethodId(e.target.value);
                  setChequeNumber('');
                  setBankName('');
                  setChequeDate('');
                  setReferenceNumber('');
                  setCardLast4('');
                }}
              >
                <option value="">Select method</option>
                {(paymentMethods.data?.items ?? []).map((pm) => (
                  <option key={pm.id} value={pm.id}>
                    {pm.name}
                  </option>
                ))}
              </SelectInput>
            </FormField>
            <FormField label="Notes" htmlFor="enotes">
              <TextInput
                id="enotes"
                placeholder="Remarks"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </FormField>
          </div>

          {pmKind === 'cheque' ? (
            <div className="grid gap-4 rounded-xl border border-[var(--color-line)] bg-[var(--color-bg)] p-4 sm:grid-cols-3">
              <FormField label="Cheque number" htmlFor="echq">
                <TextInput
                  id="echq"
                  placeholder="e.g. 004512"
                  value={chequeNumber}
                  onChange={(e) => setChequeNumber(e.target.value)}
                />
              </FormField>
              <FormField label="Bank name" htmlFor="ebank">
                <TextInput
                  id="ebank"
                  placeholder="e.g. Commercial Bank"
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                />
              </FormField>
              <FormField label="Cheque date" htmlFor="echqdate">
                <DateInput id="echqdate" value={chequeDate} onChange={(e) => setChequeDate(e.target.value)} />
              </FormField>
            </div>
          ) : null}

          {pmKind === 'bank' ? (
            <div className="grid gap-4 rounded-xl border border-[var(--color-line)] bg-[var(--color-bg)] p-4 sm:grid-cols-2">
              <FormField label="Bank name" htmlFor="ebank">
                <TextInput
                  id="ebank"
                  placeholder="e.g. Sampath Bank"
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                />
              </FormField>
              <FormField label="Reference number" htmlFor="eref">
                <TextInput
                  id="eref"
                  placeholder="Transfer / deposit ref"
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                />
              </FormField>
            </div>
          ) : null}

          {pmKind === 'card' ? (
            <div className="grid gap-4 rounded-xl border border-[var(--color-line)] bg-[var(--color-bg)] p-4 sm:grid-cols-2">
              <FormField label="Reference / approval code" htmlFor="eref">
                <TextInput
                  id="eref"
                  placeholder="Approval or slip ref"
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                />
              </FormField>
              <FormField label="Card last 4 digits" htmlFor="ecard4">
                <TextInput
                  id="ecard4"
                  inputMode="numeric"
                  maxLength={4}
                  placeholder="1234"
                  value={cardLast4}
                  onChange={(e) => setCardLast4(e.target.value.replace(/\D/g, ''))}
                />
              </FormField>
            </div>
          ) : null}

          {pmKind === 'other' ? (
            <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-bg)] p-4">
              <FormField label="Reference number" htmlFor="eref">
                <TextInput
                  id="eref"
                  placeholder="Transaction reference"
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                />
              </FormField>
            </div>
          ) : null}

          <div className="flex justify-end gap-2 border-t border-[var(--color-line)] pt-4">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={create.isPending}
              onClick={(event) => {
                if (!event.currentTarget.form?.reportValidity()) return;
                create.mutate(false);
              }}
            >
              Record expense
            </Button>
            <Button type="submit" disabled={create.isPending}>
              {create.isPending ? 'Saving...' : 'Record & email voucher'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

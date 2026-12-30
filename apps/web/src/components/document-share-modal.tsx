import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, Modal, feedback } from '@cluberp/ui';
import { api, ApiClientError } from '../api.js';
import { useAuth } from '../auth.js';

export type ShareablePdfDocument = {
  title: string;
  filename: string;
  blob: Blob;
  blobUrl: string;
  toEmail?: string;
  ccEmail?: string;
  phone?: string;
  defaultSubject?: string;
  defaultBody?: string;
  whatsappMessage?: string;
};

type PreviewView = 'preview' | 'email';
const EMAIL_FORM_ID = 'document-email-form';
const MAX_RECENT_EMAILS = 20;

function isEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function splitEmails(value: string) {
  return value
    .split(/[,;]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function recentKey(tenantId: string) {
  return `cluberp.document-emails.${tenantId}`;
}

function loadRecentEmails(tenantId: string | null | undefined): string[] {
  if (!tenantId || typeof localStorage === 'undefined') return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(recentKey(tenantId)) ?? '[]') as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string' && isEmail(item.trim()));
  } catch {
    return [];
  }
}

function rememberEmails(tenantId: string | null | undefined, emails: string[]) {
  if (!tenantId || typeof localStorage === 'undefined') return;
  const seen = new Set<string>();
  const next: string[] = [];
  for (const email of [...emails, ...loadRecentEmails(tenantId)]) {
    const trimmed = email.trim();
    if (!isEmail(trimmed)) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    next.push(trimmed);
    if (next.length >= MAX_RECENT_EMAILS) break;
  }
  localStorage.setItem(recentKey(tenantId), JSON.stringify(next));
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      if (typeof result !== 'string') {
        reject(new Error('Could not read attachment.'));
        return;
      }
      const base64 = result.split(',')[1];
      if (!base64) {
        reject(new Error('Could not read attachment.'));
        return;
      }
      resolve(base64);
    };
    reader.onerror = () => reject(reader.error ?? new Error('Could not read attachment.'));
    reader.readAsDataURL(blob);
  });
}

function normalizeWhatsAppPhone(phone: string): string | null {
  const trimmed = phone.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('+')) {
    const digits = trimmed.slice(1).replace(/\D/g, '');
    return digits || null;
  }
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return null;
  if (digits.startsWith('00')) return digits.slice(2);
  if (digits.startsWith('0') && digits.length === 10) return `94${digits.slice(1)}`;
  return digits;
}

async function sharePdfViaWhatsApp(doc: ShareablePdfDocument) {
  const text = doc.whatsappMessage ?? `Please find ${doc.title}.`;
  const file = new File([doc.blob], doc.filename, { type: 'application/pdf' });

  if (typeof navigator.share === 'function' && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ title: doc.title, text, files: [file] });
      return;
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return;
    }
  }

  const phone = doc.phone ? normalizeWhatsAppPhone(doc.phone) : null;
  const url = phone
    ? `https://wa.me/${phone}?text=${encodeURIComponent(text)}`
    : `https://wa.me/?text=${encodeURIComponent(text)}`;
  window.open(url, '_blank', 'noopener,noreferrer');
}

function PrintIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden className="h-5 w-5">
      <path d="M6 9V3h12v6M6 17H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
      <rect x="6" y="13" width="12" height="8" rx="1" />
    </svg>
  );
}

function DownloadIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden className="h-5 w-5">
      <path d="M12 4v10M8 10l4 4 4-4M5 20h14" />
    </svg>
  );
}

function EmailIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden className="h-5 w-5">
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="m3 7 9 6 9-6" />
    </svg>
  );
}

function WhatsAppIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden className="h-5 w-5">
      <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 2.09.61 4.03 1.66 5.66L2 22l4.58-1.74a9.86 9.86 0 0 0 5.46 1.64h.01c5.46 0 9.91-4.45 9.91-9.91C22 6.45 17.5 2 12.04 2Zm5.8 14.2c-.24.67-1.2 1.28-1.97 1.45-.5.11-1.15.2-3.34-.71-2.8-1.22-4.6-4.15-4.74-4.34-.14-.19-1.13-1.5-1.13-2.86 0-1.36.71-2.03.96-2.31.24-.28.53-.35.7-.35.18 0 .35 0 .5.01.16.01.38-.06.59.45.21.52.72 1.76.78 1.89.07.13.11.28.02.45-.09.17-.13.28-.26.43-.13.15-.28.33-.4.44-.13.12-.27.25-.12.49.15.24.67 1.1 1.44 1.78.99.88 1.82 1.15 2.08 1.28.26.13.41.11.56-.07.15-.18.64-.75.81-1.01.17-.26.34-.22.58-.13.24.09 1.52.72 1.78.85.26.13.43.2.49.31.06.11.06.64-.18 1.31Z" />
    </svg>
  );
}

function BackIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden className="h-5 w-5">
      <path d="M15 6l-6 6 6 6" />
    </svg>
  );
}

function PdfToolbarButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="inline-flex h-10 w-10 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--color-line)] bg-[var(--color-surface)] text-[var(--color-muted)] transition-colors hover:border-[var(--color-brand)]/45 hover:bg-[var(--color-bg)] hover:text-[var(--color-ink)] disabled:cursor-not-allowed disabled:opacity-40"
    >
      {children}
    </button>
  );
}

const phoneSheetStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
  width: '100%',
  height: '100%',
  maxWidth: 'none',
  maxHeight: 'none',
  margin: 0,
  transform: 'none',
  borderRadius: 0,
  padding: 0,
};

function usePhoneSheet() {
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const query = window.matchMedia('(max-width: 767px)');
    const apply = () => setPhone(query.matches);
    apply();
    query.addEventListener('change', apply);
    return () => query.removeEventListener('change', apply);
  }, []);
  return phone;
}

type EmailSuggestion = {
  email: string;
  label?: string;
};

function EmailSuggestions({
  items,
  activeIndex,
  onPick,
}: {
  items: EmailSuggestion[];
  activeIndex: number;
  onPick: (email: string) => void;
}) {
  return (
    <ul className="absolute left-0 top-full z-30 mt-1 max-h-60 w-72 overflow-y-auto rounded-[var(--radius-sm)] border border-[var(--color-line)] bg-[var(--color-surface)] py-1 shadow-[var(--shadow-card)]">
      {items.map((item, idx) => (
        <li key={item.email.toLowerCase()}>
          <button
            type="button"
            className={`flex w-full min-w-0 flex-col px-3 py-2 text-left text-sm transition-colors ${
              idx === activeIndex
                ? 'bg-[#eff6ff] text-[#1d4ed8]'
                : 'text-[var(--color-ink)] hover:bg-[var(--color-bg)]'
            }`}
            onPointerDown={(event) => {
              event.preventDefault();
              event.stopPropagation();
              onPick(item.email);
            }}
          >
            {item.label ? <span className="truncate text-xs font-semibold">{item.label}</span> : null}
            <span className={`truncate ${item.label ? 'text-xs text-[var(--color-muted)]' : 'font-medium'}`}>
              {item.email}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function DocumentEmailForm({
  document,
  availableAttachments,
  formId,
  onSent,
  onSendingChange,
}: {
  document: ShareablePdfDocument | null;
  availableAttachments?: ShareablePdfTab[];
  formId: string;
  onSent: () => void;
  onSendingChange?: (sending: boolean) => void;
}) {
  const auth = useAuth();
  const attachmentItems: ShareablePdfTab[] =
    availableAttachments && availableAttachments.length > 0
      ? availableAttachments
      : document
        ? [{ key: 'primary', label: document.filename, document }]
        : [];
  const [selectedKeys, setSelectedKeys] = useState<string[]>(() => attachmentItems.map((item) => item.key));
  const initialTo = document?.toEmail?.trim() ? splitEmails(document.toEmail) : [];
  const initialCc = document?.ccEmail?.trim() ? splitEmails(document.ccEmail) : [];
  const [toList, setToList] = useState<string[]>(initialTo);
  const toListRef = useRef<string[]>(initialTo);
  const [toQuery, setToQuery] = useState('');
  const [subject, setSubject] = useState(document?.defaultSubject ?? document?.title ?? '');
  const [body, setBody] = useState(document?.defaultBody ?? '');
  const [extraCc, setExtraCc] = useState<string[]>(initialCc);
  const extraCcRef = useRef<string[]>(initialCc);
  const ccDraftRef = useRef<HTMLInputElement>(null);
  const toInputRef = useRef<HTMLInputElement>(null);
  const [ccQuery, setCcQuery] = useState('');
  const [addressMenu, setAddressMenu] = useState<'to' | 'cc' | null>(null);
  const [highlightIndex, setHighlightIndex] = useState(0);
  const [recentTick, setRecentTick] = useState(0);

  const membersQuery = useQuery({
    queryKey: ['members-email-autocomplete'],
    queryFn: () =>
      api<{ items: Array<{ id: string; code: string; firstName: string; lastName: string; email?: string | null }> }>(
        '/v1/members?limit=100&offset=0',
      ),
    staleTime: 60_000,
  });

  function replaceToList(next: string[]) {
    toListRef.current = next;
    setToList(next);
  }

  function replaceExtraCc(next: string[]) {
    extraCcRef.current = next;
    setExtraCc(next);
  }

  useEffect(() => {
    setSelectedKeys(attachmentItems.map((item) => item.key));
  }, [availableAttachments, document]);

  useEffect(() => {
    const nextTo = document?.toEmail?.trim() ? splitEmails(document.toEmail) : [];
    const nextCc = document?.ccEmail?.trim()
      ? splitEmails(document.ccEmail).filter((email) => !nextTo.some((to) => to.toLowerCase() === email.toLowerCase()))
      : [];
    replaceToList(nextTo);
    setToQuery('');
    if (toInputRef.current) toInputRef.current.value = '';
    setSubject(document?.defaultSubject ?? document?.title ?? '');
    setBody(document?.defaultBody ?? '');
    replaceExtraCc(nextCc);
    setCcQuery('');
    setAddressMenu(null);
    if (ccDraftRef.current) ccDraftRef.current.value = '';
    if (nextTo.length === 0) {
      window.setTimeout(() => toInputRef.current?.focus(), 0);
    }
  }, [document]);

  const allSuggestions = useMemo<EmailSuggestion[]>(() => {
    void recentTick;
    const seen = new Set<string>();
    const list: EmailSuggestion[] = [];
    for (const member of membersQuery.data?.items ?? []) {
      const email = member.email?.trim();
      if (!email || !isEmail(email)) continue;
      const key = email.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const name = `${member.firstName} ${member.lastName}`.trim();
      list.push({ email, label: name ? `${name} (${member.code})` : member.code });
    }
    for (const email of loadRecentEmails(auth.tenantId)) {
      const key = email.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      list.push({ email });
    }
    return list;
  }, [auth.tenantId, membersQuery.data, recentTick]);

  const toSuggestions = useMemo(() => {
    const blocked = new Set(toList.map((e) => e.toLowerCase()));
    const needle = toQuery.trim().toLowerCase();
    return allSuggestions
      .filter((item) => {
        if (blocked.has(item.email.toLowerCase())) return false;
        if (!needle) return true;
        return item.email.toLowerCase().includes(needle) || (item.label?.toLowerCase().includes(needle) ?? false);
      })
      .slice(0, 8);
  }, [allSuggestions, toQuery, toList]);

  const ccSuggestions = useMemo(() => {
    const blocked = new Set([...toList.map((e) => e.toLowerCase()), ...extraCc.map((e) => e.toLowerCase())].filter(Boolean));
    const needle = ccQuery.trim().toLowerCase();
    return allSuggestions
      .filter((item) => {
        if (blocked.has(item.email.toLowerCase())) return false;
        if (!needle) return true;
        return item.email.toLowerCase().includes(needle) || (item.label?.toLowerCase().includes(needle) ?? false);
      })
      .slice(0, 8);
  }, [allSuggestions, ccQuery, extraCc, toList]);

  function collectToList() {
    const draft = toInputRef.current?.value ?? '';
    const candidates = [...toListRef.current, ...splitEmails(draft)];
    const next: string[] = [];
    const seen = new Set<string>();
    for (const item of candidates) {
      if (!isEmail(item)) continue;
      const key = item.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      next.push(item);
    }
    return next;
  }

  function addToAddress(email: string) {
    const current = toListRef.current;
    const blocked = new Set(current.map((item) => item.toLowerCase()));
    if (!blocked.has(email.toLowerCase())) {
      replaceToList([...current, email].slice(0, 20));
      rememberEmails(auth.tenantId, [email]);
      setRecentTick((t) => t + 1);
    }
    if (toInputRef.current) toInputRef.current.value = '';
    setToQuery('');
    setAddressMenu(null);
  }

  function commitToDraft(notify = false) {
    const draft = toInputRef.current?.value ?? '';
    if (!draft.trim()) return;
    const added = splitEmails(draft);
    const invalid = added.find((item) => !isEmail(item));
    if (invalid) {
      if (notify) feedback.error('Enter a valid recipient email address.');
      return;
    }
    const current = toListRef.current;
    const blocked = new Set(current.map((item) => item.toLowerCase()));
    const next = [...current];
    for (const item of added) {
      const key = item.toLowerCase();
      if (blocked.has(key)) continue;
      blocked.add(key);
      next.push(item);
    }
    replaceToList(next.slice(0, 20));
    rememberEmails(auth.tenantId, added);
    setRecentTick((t) => t + 1);
    if (toInputRef.current) toInputRef.current.value = '';
    setToQuery('');
    setAddressMenu(null);
  }

  function collectExtraCc() {
    const draft = ccDraftRef.current?.value ?? '';
    const candidates = [...extraCcRef.current, ...splitEmails(draft)];
    const blocked = new Set(toListRef.current.map((e) => e.toLowerCase()));
    const next: string[] = [];
    const seen = new Set<string>();
    for (const item of candidates) {
      if (!isEmail(item)) continue;
      const key = item.toLowerCase();
      if (blocked.has(key) || seen.has(key)) continue;
      seen.add(key);
      next.push(item);
    }
    return next;
  }

  function addCcAddress(email: string) {
    const current = extraCcRef.current;
    const blocked = new Set([...current.map((item) => item.toLowerCase()), ...toListRef.current.map((e) => e.toLowerCase())]);
    if (!blocked.has(email.toLowerCase())) {
      replaceExtraCc([...current, email].slice(0, 20));
      rememberEmails(auth.tenantId, [email]);
      setRecentTick((t) => t + 1);
    }
    if (ccDraftRef.current) ccDraftRef.current.value = '';
    setCcQuery('');
    setAddressMenu(null);
  }

  function commitCcDraft(notify = false) {
    const draft = ccDraftRef.current?.value ?? '';
    if (!draft.trim()) return;
    const added = splitEmails(draft);
    const invalid = added.find((item) => !isEmail(item));
    if (invalid) {
      if (notify) feedback.error('Enter a valid Cc email address.');
      return;
    }
    const current = extraCcRef.current;
    const blocked = new Set([...current.map((item) => item.toLowerCase()), ...toListRef.current.map((e) => e.toLowerCase())]);
    const next = [...current];
    for (const item of added) {
      const key = item.toLowerCase();
      if (blocked.has(key)) continue;
      blocked.add(key);
      next.push(item);
    }
    replaceExtraCc(next.slice(0, 20));
    rememberEmails(auth.tenantId, added);
    setRecentTick((t) => t + 1);
    if (ccDraftRef.current) ccDraftRef.current.value = '';
    setCcQuery('');
    setAddressMenu(null);
  }

  const sendMutation = useMutation({
    mutationFn: async () => {
      if (!document) throw new Error('No document is ready to send.');
      const recipients = collectToList();
      if (recipients.length === 0) throw new Error('Enter a valid recipient email.');
      if (!subject.trim()) throw new Error('Subject is required.');
      if (!body.trim()) throw new Error('Message is required.');

      const cc = collectExtraCc();
      const chosen = attachmentItems.filter((item) => selectedKeys.includes(item.key));
      const attachments = await Promise.all(
        chosen.map(async (item) => ({
          filename: item.document.filename,
          contentType: 'application/pdf' as const,
          contentBase64: await blobToBase64(item.document.blob),
        })),
      );
      const result = await api<{ ok: boolean; to: string }>('/v1/messaging/send-document-email', {
        method: 'POST',
        body: JSON.stringify({
          to: recipients,
          cc: cc.length ? cc : undefined,
          subject: subject.trim(),
          body: body.trim(),
          attachments,
        }),
      });
      rememberEmails(auth.tenantId, [...recipients, ...cc]);
      setRecentTick((t) => t + 1);
      return result;
    },
    onSuccess: (result) => {
      feedback.success(`Email sent to ${result.to}.`);
      onSent();
    },
    onError: (error) => {
      if (error instanceof ApiClientError) feedback.fromApi(error.body);
      else feedback.error(error instanceof Error ? error.message : 'Could not send email.');
    },
  });

  useEffect(() => {
    onSendingChange?.(sendMutation.isPending);
  }, [onSendingChange, sendMutation.isPending]);

  const isSending = sendMutation.isPending;

  return (
    <form
      id={formId}
      className="relative flex h-full min-h-0 flex-col"
      autoComplete="off"
      onSubmit={(event) => {
        event.preventDefault();
        if (sendMutation.isPending) return;
        sendMutation.mutate();
      }}
    >
      <fieldset className="flex min-h-0 flex-1 flex-col border-0 p-0" disabled={isSending}>
        <div
          className={`shrink-0 border-b border-[var(--color-line)] px-5 py-3 sm:px-6 ${addressMenu === 'to' ? 'relative z-20' : ''}`}
        >
          <div className="flex min-h-11 items-center gap-3">
            <span className="w-14 shrink-0 text-sm text-[var(--color-muted)]">To</span>
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
              {toList.map((email) => (
                <span
                  key={email}
                  className="inline-flex max-w-full items-center gap-2 rounded-full border border-[var(--color-line)] bg-[var(--color-bg)] py-1.5 pl-3.5 pr-1.5 text-sm font-medium text-[var(--color-ink)]"
                >
                  <span className="truncate">{email}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${email}`}
                    className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[var(--color-muted)] hover:bg-black/10 hover:text-[var(--color-ink)]"
                    onClick={() => replaceToList(toListRef.current.filter((item) => item !== email))}
                  >
                    <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="h-3.5 w-3.5" aria-hidden>
                      <path d="M3 3l6 6M9 3l-6 6" />
                    </svg>
                  </button>
                </span>
              ))}
              <div className="relative min-w-[8rem] flex-1">
                <input
                  ref={toInputRef}
                  type="text"
                  name="recipient-search-to"
                  autoComplete="new-password"
                  spellCheck={false}
                  data-lpignore="true"
                  data-1p-ignore="true"
                  data-form-type="other"
                  placeholder={toList.length > 0 ? 'Add another recipient' : 'Enter address'}
                  className="h-8 w-full border-0 bg-transparent p-0 text-sm text-[var(--color-ink)] outline-none placeholder:text-[var(--color-muted)]"
                  onFocus={() => {
                    setHighlightIndex(0);
                    setAddressMenu('to');
                  }}
                  onChange={(event) => {
                    const value = event.target.value;
                    if (value.includes(',') || value.includes(';')) {
                      commitToDraft(true);
                      return;
                    }
                    setToQuery(value);
                    setHighlightIndex(0);
                    setAddressMenu('to');
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'ArrowDown' && toSuggestions.length > 0) {
                      event.preventDefault();
                      setAddressMenu('to');
                      setHighlightIndex((i) => (i + 1) % toSuggestions.length);
                      return;
                    }
                    if (event.key === 'ArrowUp' && toSuggestions.length > 0) {
                      event.preventDefault();
                      setAddressMenu('to');
                      setHighlightIndex((i) => (i - 1 + toSuggestions.length) % toSuggestions.length);
                      return;
                    }
                    if (event.key === 'Escape') {
                      setAddressMenu(null);
                      return;
                    }
                    if (event.key === 'Enter' || event.key === ',') {
                      event.preventDefault();
                      const draft = event.currentTarget.value.trim();
                      const picked =
                        addressMenu === 'to' && toSuggestions.length > 0 && (!draft || !isEmail(draft))
                          ? toSuggestions[Math.min(highlightIndex, toSuggestions.length - 1)]
                          : undefined;
                      if (picked) {
                        addToAddress(picked.email);
                        return;
                      }
                      commitToDraft(true);
                    } else if (event.key === 'Backspace' && !event.currentTarget.value && toListRef.current.length > 0) {
                      replaceToList(toListRef.current.slice(0, -1));
                    }
                  }}
                  onBlur={() => {
                    commitToDraft(false);
                    window.setTimeout(() => setAddressMenu((cur) => (cur === 'to' ? null : cur)), 150);
                  }}
                />
                {addressMenu === 'to' && toSuggestions.length > 0 ? (
                  <EmailSuggestions items={toSuggestions} activeIndex={highlightIndex} onPick={addToAddress} />
                ) : null}
              </div>
            </div>
          </div>
        </div>

        <div
          className={`shrink-0 border-b border-[var(--color-line)] px-5 py-3 sm:px-6 ${addressMenu === 'cc' ? 'relative z-20' : ''}`}
        >
          <div className="flex min-h-11 items-center gap-3">
            <span className="w-14 shrink-0 text-sm text-[var(--color-muted)]">Cc</span>
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
              {extraCc.map((email) => (
                <span
                  key={email}
                  className="inline-flex max-w-full items-center gap-2 rounded-full border border-[var(--color-line)] bg-[var(--color-bg)] py-1.5 pl-3.5 pr-1.5 text-sm font-medium text-[var(--color-ink)]"
                >
                  <span className="truncate">{email}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${email}`}
                    className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[var(--color-muted)] hover:bg-black/10 hover:text-[var(--color-ink)]"
                    onClick={() => replaceExtraCc(extraCcRef.current.filter((item) => item !== email))}
                  >
                    <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="h-3.5 w-3.5" aria-hidden>
                      <path d="M3 3l6 6M9 3l-6 6" />
                    </svg>
                  </button>
                </span>
              ))}
              <div className="relative min-w-[8rem] flex-1">
                <input
                  ref={ccDraftRef}
                  type="text"
                  name="recipient-search-cc"
                  autoComplete="new-password"
                  spellCheck={false}
                  data-lpignore="true"
                  data-1p-ignore="true"
                  data-form-type="other"
                  placeholder="Add Cc recipient"
                  className="h-8 w-full border-0 bg-transparent p-0 text-sm text-[var(--color-ink)] outline-none placeholder:text-[var(--color-muted)]"
                  onFocus={() => {
                    setHighlightIndex(0);
                    setAddressMenu('cc');
                  }}
                  onChange={(event) => {
                    const value = event.target.value;
                    if (value.includes(',') || value.includes(';')) {
                      commitCcDraft(true);
                      return;
                    }
                    setCcQuery(value);
                    setHighlightIndex(0);
                    setAddressMenu('cc');
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'ArrowDown' && ccSuggestions.length > 0) {
                      event.preventDefault();
                      setAddressMenu('cc');
                      setHighlightIndex((i) => (i + 1) % ccSuggestions.length);
                      return;
                    }
                    if (event.key === 'ArrowUp' && ccSuggestions.length > 0) {
                      event.preventDefault();
                      setAddressMenu('cc');
                      setHighlightIndex((i) => (i - 1 + ccSuggestions.length) % ccSuggestions.length);
                      return;
                    }
                    if (event.key === 'Escape') {
                      setAddressMenu(null);
                      return;
                    }
                    if (event.key === 'Enter' || event.key === ',') {
                      event.preventDefault();
                      const draft = event.currentTarget.value.trim();
                      const picked =
                        addressMenu === 'cc' && ccSuggestions.length > 0 && (!draft || !isEmail(draft))
                          ? ccSuggestions[Math.min(highlightIndex, ccSuggestions.length - 1)]
                          : undefined;
                      if (picked) {
                        addCcAddress(picked.email);
                        return;
                      }
                      commitCcDraft(true);
                    } else if (event.key === 'Backspace' && !event.currentTarget.value && extraCcRef.current.length > 0) {
                      replaceExtraCc(extraCcRef.current.slice(0, -1));
                    }
                  }}
                  onBlur={() => {
                    commitCcDraft(false);
                    window.setTimeout(() => setAddressMenu((cur) => (cur === 'cc' ? null : cur)), 150);
                  }}
                />
                {addressMenu === 'cc' && ccSuggestions.length > 0 ? (
                  <EmailSuggestions items={ccSuggestions} activeIndex={highlightIndex} onPick={addCcAddress} />
                ) : null}
              </div>
            </div>
          </div>
        </div>

        <div className="shrink-0 border-b border-[var(--color-line)] px-5 py-3 sm:px-6">
          <div className="flex min-h-11 items-center gap-3">
            <span className="w-14 shrink-0 text-sm text-[var(--color-muted)]">Subject</span>
            <input
              type="text"
              autoComplete="off"
              placeholder="Subject"
              value={subject}
              onChange={(event) => setSubject(event.target.value)}
              className="min-w-0 flex-1 border-0 bg-transparent p-0 text-sm font-medium text-[var(--color-ink)] outline-none placeholder:font-normal placeholder:text-[var(--color-muted)]"
            />
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 sm:px-6">
          <textarea
            placeholder="Write your message"
            value={body}
            onChange={(event) => setBody(event.target.value)}
            className="h-[min(420px,calc(92vh-340px))] min-h-[220px] w-full resize-none border-0 bg-transparent p-0 text-[15px] leading-7 text-[var(--color-ink)] outline-none placeholder:text-[var(--color-muted)]"
          />
        </div>

        <div className="shrink-0 border-t border-[var(--color-line)] bg-[var(--color-bg)] px-5 py-3 sm:px-6">
          <div className="flex flex-wrap items-center gap-2">
            {attachmentItems.map((item) => {
              const checked = selectedKeys.includes(item.key);
              return (
                <label
                  key={item.key}
                  className={`inline-flex max-w-full cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 transition-colors ${
                    checked
                      ? 'border-[#bfdbfe] bg-[#eff6ff] text-[var(--color-ink)]'
                      : 'border-[var(--color-line)] bg-[var(--color-surface)] text-[var(--color-muted)] opacity-75'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(event) => {
                      setSelectedKeys((cur) =>
                        event.target.checked
                          ? Array.from(new Set([...cur, item.key]))
                          : cur.filter((key) => key !== item.key),
                      );
                    }}
                    className="h-4 w-4 cursor-pointer accent-[#1a73e8]"
                  />
                  <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#e8f0fe] text-[#1a73e8]">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden className="h-3.5 w-3.5">
                      <path d="M14 3H8a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V8l-5-5Z" />
                      <path d="M14 3v5h5M10 13h4M10 17h4" />
                    </svg>
                  </span>
                  <span className="min-w-0 truncate text-sm font-medium">
                    {item.document.filename}
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      </fieldset>

      {isSending ? (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-[var(--color-surface)]/75 backdrop-blur-[1px]">
          <div className="flex items-center gap-3 rounded-[var(--radius-sm)] border border-[var(--color-line)] bg-[var(--color-surface)] px-4 py-3 shadow-[var(--shadow-card)]">
            <span
              className="inline-block h-5 w-5 animate-spin rounded-full border-2 border-[var(--color-line)] border-t-[var(--color-brand)]"
              aria-hidden
            />
            <span className="text-sm font-medium text-[var(--color-ink)]">Sending email…</span>
          </div>
        </div>
      ) : null}
    </form>
  );
}

export type ShareablePdfTab = {
  key: string;
  label: string;
  document: ShareablePdfDocument;
};

export function DocumentShareModal({
  open,
  document,
  tabs,
  initialView = 'preview',
  onOpenChange,
}: {
  open: boolean;
  document?: ShareablePdfDocument | null;
  tabs?: ShareablePdfTab[];
  initialView?: PreviewView;
  onOpenChange: (open: boolean) => void;
}) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [view, setView] = useState<PreviewView>(initialView);
  const [sending, setSending] = useState(false);
  const [activeTabKey, setActiveTabKey] = useState<string>(tabs?.[0]?.key ?? '');

  useEffect(() => {
    if (open) {
      setView(initialView);
      setActiveTabKey(tabs?.[0]?.key ?? '');
    } else {
      setSending(false);
    }
  }, [open, initialView, tabs]);

  const activeDocument =
    (tabs && tabs.length > 0 ? tabs.find((t) => t.key === activeTabKey)?.document ?? tabs[0]?.document : null) ??
    document ??
    null;

  const printPdf = () => {
    const iframe = iframeRef.current;
    if (!iframe?.contentWindow) return;
    iframe.contentWindow.focus();
    iframe.contentWindow.print();
  };

  const downloadPdf = () => {
    if (!activeDocument) return;
    const link = window.document.createElement('a');
    link.href = activeDocument.blobUrl;
    link.download = activeDocument.filename;
    link.click();
  };

  const shareWhatsApp = () => {
    if (!activeDocument) return;
    void sharePdfViaWhatsApp(activeDocument).catch((error) => {
      feedback.error(error instanceof Error ? error.message : 'Could not open WhatsApp.');
    });
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && sending) return;
    onOpenChange(nextOpen);
  };

  const isEmailView = view === 'email';
  const phoneSheet = usePhoneSheet();
  const title = isEmailView ? 'New message' : activeDocument?.title ?? 'Document preview';

  const toolbarActions = isEmailView ? (
    <>
      <PdfToolbarButton label="Back to preview" disabled={sending} onClick={() => setView('preview')}>
        <BackIcon />
      </PdfToolbarButton>
      <PdfToolbarButton label="Share on WhatsApp" disabled={sending} onClick={shareWhatsApp}>
        <WhatsAppIcon />
      </PdfToolbarButton>
      <Button type="submit" form={EMAIL_FORM_ID} className="h-10 px-5" disabled={sending}>
        {sending ? 'Sending…' : 'Send'}
      </Button>
    </>
  ) : (
    <>
      <PdfToolbarButton label="Print" onClick={printPdf}>
        <PrintIcon />
      </PdfToolbarButton>
      <PdfToolbarButton label="Download PDF" onClick={downloadPdf}>
        <DownloadIcon />
      </PdfToolbarButton>
      <PdfToolbarButton label="Send email" onClick={() => setView('email')}>
        <EmailIcon />
      </PdfToolbarButton>
      <PdfToolbarButton label="Share on WhatsApp" onClick={shareWhatsApp}>
        <WhatsAppIcon />
      </PdfToolbarButton>
    </>
  );

  return (
    <Modal
      open={open}
      title={title}
      onOpenChange={handleOpenChange}
      style={phoneSheet ? phoneSheetStyle : undefined}
      className="ibilz-pdf-preview flex h-[min(920px,100dvh)] w-[min(980px,100vw)] max-w-none flex-col overflow-hidden rounded-none !p-0 sm:h-[min(920px,92vh)] sm:w-[min(980px,96vw)] sm:rounded-[var(--radius-md)] sm:!p-0"
      headerClassName="ibilz-pdf-preview__bar mb-0 shrink-0 border-b border-[var(--color-line)] px-3 py-3 sm:px-6 sm:py-3.5"
      innerClassName="flex min-h-0 flex-1 flex-col"
      actions={toolbarActions}
    >
      {view === 'preview' && tabs && tabs.length > 1 ? (
        <div className="flex shrink-0 items-center gap-2 border-b border-[var(--color-line)] bg-[var(--color-surface)] px-3 py-2.5 sm:px-6">
          <div className="inline-flex items-center gap-1 rounded-full border border-[var(--color-line)] bg-[var(--color-bg)] p-1">
            {tabs.map((tab) => {
              const active = tab.key === (activeTabKey || tabs[0]?.key);
              return (
                <button
                  key={tab.key}
                  type="button"
                  disabled={sending}
                  onClick={() => setActiveTabKey(tab.key)}
                  className={`rounded-full px-4 py-1.5 text-sm font-semibold transition-colors ${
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
      ) : null}

      {view === 'preview' ? (
        <div className="ibilz-pdf-preview__stage min-h-0 flex-1 bg-[var(--color-bg)] p-2 sm:p-4">
          {activeDocument ? (
            <iframe
              key={activeDocument.blobUrl}
              ref={iframeRef}
              title={activeDocument.title}
              src={`${activeDocument.blobUrl}#toolbar=0&navpanes=0&view=FitH`}
              className="h-[calc(100dvh-7.25rem)] w-full rounded-[var(--radius-sm)] border border-[var(--color-line)] bg-white sm:h-[min(760px,calc(92vh-180px))]"
            />
          ) : null}
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-hidden bg-[var(--color-surface)]">
          <DocumentEmailForm
            document={activeDocument}
            availableAttachments={tabs}
            formId={EMAIL_FORM_ID}
            onSendingChange={setSending}
            onSent={() => handleOpenChange(false)}
          />
        </div>
      )}
    </Modal>
  );
}

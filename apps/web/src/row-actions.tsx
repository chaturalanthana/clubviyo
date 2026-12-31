import type { ReactNode } from 'react';

export const ACTION_COLUMN_BASE = {
  id: 'actions',
  header: 'Actions',
  align: 'right' as const,
  className: 'w-[1%] whitespace-nowrap',
  headerClassName: 'w-[1%] whitespace-nowrap text-right',
};

export function RowActions({ children }: { children: ReactNode }) {
  return <div className="inline-flex items-center justify-end gap-1">{children}</div>;
}

type IconButtonProps = {
  label: string;
  onClick: () => void;
  tone?: 'default' | 'brand' | 'danger' | 'success';
  disabled?: boolean;
  children: ReactNode;
};

export function RowActionIcon({
  label,
  onClick,
  tone = 'default',
  disabled,
  children,
}: IconButtonProps) {
  const toneClass =
    tone === 'danger'
      ? 'text-[var(--color-muted)] hover:bg-red-50 hover:text-[var(--color-danger,#dc2626)]'
      : tone === 'success'
        ? 'text-[var(--color-muted)] hover:bg-emerald-50 hover:text-emerald-700'
        : tone === 'brand'
          ? 'text-[var(--color-muted)] hover:bg-[var(--color-bg)] hover:text-[var(--color-brand)]'
          : 'text-[var(--color-muted)] hover:bg-[var(--color-bg)] hover:text-[var(--color-ink)]';

  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex h-8 w-8 items-center justify-center rounded-lg transition-colors disabled:opacity-40 ${toneClass}`}
    >
      {children}
    </button>
  );
}

export function EditActionButton({ onClick, label = 'Edit' }: { onClick: () => void; label?: string }) {
  return (
    <RowActionIcon label={label} tone="brand" onClick={onClick}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden>
        <path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
        <path d="M18.375 2.625a1 1 0 0 1 3 3l-9.013 9.014a2 2 0 0 1-.853.505l-2.873.84a.5.5 0 0 1-.62-.62l.84-2.873a2 2 0 0 1 .506-.852z" />
      </svg>
    </RowActionIcon>
  );
}

export function DeleteActionButton({ onClick, label = 'Delete' }: { onClick: () => void; label?: string }) {
  return (
    <RowActionIcon label={label} tone="danger" onClick={onClick}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden>
        <path d="M3 6h18" />
        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
        <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
        <line x1="10" y1="11" x2="10" y2="17" />
        <line x1="14" y1="11" x2="14" y2="17" />
      </svg>
    </RowActionIcon>
  );
}

export function ActiveToggleButton({ active, onClick }: { active: boolean; onClick: () => void }) {
  return (
    <RowActionIcon label={active ? 'Make inactive' : 'Make active'} tone={active ? 'default' : 'success'} onClick={onClick}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden>
        <path d="M12 3v9" />
        <path d="M6.6 6.6a8 8 0 1 0 10.8 0" />
      </svg>
    </RowActionIcon>
  );
}

export function ApproveActionButton({ onClick, label = 'Approve' }: { onClick: () => void; label?: string }) {
  return (
    <RowActionIcon label={label} tone="success" onClick={onClick}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden>
        <polyline points="20 6 9 17 4 12" />
      </svg>
    </RowActionIcon>
  );
}

export function RejectActionButton({ onClick, label = 'Reject' }: { onClick: () => void; label?: string }) {
  return (
    <RowActionIcon label={label} tone="danger" onClick={onClick}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden>
        <line x1="18" y1="6" x2="6" y2="18" />
        <line x1="6" y1="6" x2="18" y2="18" />
      </svg>
    </RowActionIcon>
  );
}

export function ResultActionButton({ onClick, label = 'Record result' }: { onClick: () => void; label?: string }) {
  return (
    <RowActionIcon label={label} tone="brand" onClick={onClick}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden>
        <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
        <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
        <path d="M4 22h16" />
        <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
        <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
        <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
      </svg>
    </RowActionIcon>
  );
}

export function OpenActionButton({ onClick, label = 'Open' }: { onClick: () => void; label?: string }) {
  return (
    <RowActionIcon label={label} tone="brand" onClick={onClick}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden>
        <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
        <polyline points="15 3 21 3 21 9" />
        <line x1="10" y1="14" x2="21" y2="3" />
      </svg>
    </RowActionIcon>
  );
}

export function PrintActionButton({ onClick, label = 'Print' }: { onClick: () => void; label?: string }) {
  return (
    <RowActionIcon label={label} onClick={onClick}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden>
        <path d="M6 9V3h12v6M6 17H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
        <rect x="6" y="13" width="12" height="8" rx="1" />
      </svg>
    </RowActionIcon>
  );
}

export function EmailActionButton({ onClick, label = 'Send email' }: { onClick: () => void; label?: string }) {
  return (
    <RowActionIcon label={label} tone="brand" onClick={onClick}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden>
        <rect x="3" y="5" width="18" height="14" rx="2" />
        <path d="m3 7 9 6 9-6" />
      </svg>
    </RowActionIcon>
  );
}

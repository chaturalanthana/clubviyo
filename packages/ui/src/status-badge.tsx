import { cn } from './cn.js';

const tones: Record<string, string> = {
  draft: 'text-[var(--color-muted)]',
  approved: 'text-[var(--color-warning)]',
  posted: 'text-[var(--color-success)]',
  converted: 'text-sky-700',
  completed: 'text-[var(--color-success)]',
  cancelled: 'text-[var(--color-muted)]',
  voided: 'text-[var(--color-danger)]',
  reversed: 'text-[var(--color-danger)]',
  returned: 'text-[var(--color-warning)]',
  partially_settled: 'text-sky-700',
  settled: 'text-[var(--color-success)]',
  active: 'text-[var(--color-success)]',
  inactive: 'text-[var(--color-muted)]',
  suspended: 'text-[var(--color-danger)]',
  disabled: 'text-[var(--color-danger)]',
  open: 'text-sky-700',
  held: 'text-[var(--color-warning)]',
  planned: 'text-sky-700',
  in_progress: 'text-[var(--color-warning)]',
  partially_completed: 'text-sky-700',
  archived: 'text-[var(--color-muted)]',
  on_hold: 'text-[var(--color-muted)]',
  under_warranty: 'text-[var(--color-success)]',
  expired: 'text-[var(--color-danger)]',
  no_warranty: 'text-[var(--color-muted)]',
  not_applicable: 'text-[var(--color-muted)]',
  not_invoiced: 'text-[var(--color-muted)]',
  partially_invoiced: 'text-sky-700',
  fully_invoiced: 'text-[var(--color-success)]',
  due: 'text-[var(--color-warning)]',
  overdue: 'text-[var(--color-danger)]',
  lapsed: 'text-[var(--color-muted)]',
  pending: 'text-[var(--color-warning)]',
  rejected: 'text-[var(--color-danger)]',
  sent: 'text-[var(--color-success)]',
  failed: 'text-[var(--color-danger)]',
  queued: 'text-sky-700',
  scheduled: 'text-sky-700',
  home: 'text-sky-700',
  away: 'text-[var(--color-warning)]',
  injured: 'text-[var(--color-danger)]',
  cleared: 'text-[var(--color-success)]',
  present: 'text-[var(--color-success)]',
  absent: 'text-[var(--color-danger)]',
  excused: 'text-[var(--color-warning)]',
  default: 'text-[var(--color-ink)]',
};

export function StatusBadge({
  status,
  size = 'default',
}: {
  status: string;
  size?: 'default' | 'document';
}) {
  const prominent = size === 'document';
  return (
    <span
      className={cn(
        'inline-flex items-center capitalize font-bold leading-snug',
        prominent ? 'text-lg tracking-wide' : 'text-[15px]',
        tones[status] ?? tones.default,
      )}
    >
      {status.replaceAll('_', ' ')}
    </span>
  );
}

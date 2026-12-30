import { useEffect, useState, type ReactNode } from 'react';
import { IconCalendarEvent, IconMessage, IconUsers } from '@tabler/icons-react';
import { SportsBgAnimation } from '../components/sports-bg-animation.js';

export function BrandMark({ size = 'md' }: { size?: 'sm' | 'md' }) {
  const dim = size === 'md' ? 'h-11 w-11' : 'h-9 w-9';
  const icon = size === 'md' ? 'h-5 w-5' : 'h-4 w-4';
  return (
    <span
      className={`inline-flex ${dim} items-center justify-center rounded-full bg-[var(--color-brand)] text-[var(--color-brand-fg)] shadow-lg shadow-[var(--color-brand)]/25`}
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={icon} aria-hidden>
        <circle cx="12" cy="12" r="9" />
        <path d="M8 12h8M12 8v8" />
      </svg>
    </span>
  );
}

export function EyeIcon({ off }: { off?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className="h-4 w-4" aria-hidden>
      {off ? (
        <>
          <path d="M3 3l18 18" />
          <path d="M10.6 10.6a2 2 0 0 0 2.8 2.8" />
        </>
      ) : (
        <>
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
          <circle cx="12" cy="12" r="3" />
        </>
      )}
    </svg>
  );
}

export const fieldInputClass =
  '!h-12 w-full min-w-0 !rounded-full border-[var(--color-line)] bg-[var(--color-bg)] px-5';
export const authSubmitClass = '!h-12 w-full !rounded-full text-[15px]';

export function AuthPending({ label = 'Loading…' }: { label?: string }) {
  return (
    <div
      className="flex min-h-[220px] flex-col items-center justify-center gap-3"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <span
        className="h-8 w-8 animate-spin rounded-full border-[3px] border-[var(--color-brand)]/20 border-t-[var(--color-brand)]"
        aria-hidden
      />
      <p className="text-sm font-medium text-[var(--color-muted)]">{label}</p>
    </div>
  );
}

export function usePaintReady() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setReady(true));
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, []);
  return ready;
}

const highlights = [
  { icon: IconCalendarEvent, title: 'Teams & fixtures', note: 'Squads, match days and results in one calendar.' },
  { icon: IconUsers, title: 'Members & payments', note: 'Track dues, issue receipts and see who has paid.' },
  { icon: IconMessage, title: 'Member updates', note: 'Send email and SMS reminders without the spreadsheets.' },
];

export function AuthLayout({
  panelEyebrow,
  panelTitle,
  panelBody,
  panelFooter,
  children,
}: {
  panelEyebrow: string;
  panelTitle: string;
  panelBody?: string;
  panelFooter: string;
  children: ReactNode;
}) {
  return (
    <div className="relative min-h-screen overflow-hidden bg-[#F4F5F7]">
      <SportsBgAnimation />
      <main className="relative z-10 flex min-h-dvh w-full items-center justify-center px-3 py-6 sm:px-8 sm:py-12">
        <div className="grid w-full max-w-[min(1080px,100%)] overflow-hidden rounded-[28px] bg-[var(--color-surface)] shadow-[0_24px_64px_rgb(15_23_42/0.08)] ring-1 ring-slate-200/80 lg:min-h-[580px] lg:grid-cols-[1.05fr_1fr]">
          <aside className="relative m-3 hidden flex-col justify-between overflow-hidden rounded-[28px] bg-[#120E33] p-8 text-white lg:flex">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#FF5A36]">{panelEyebrow}</p>
              <h2 className="mt-3 max-w-sm text-[2rem] font-semibold leading-[1.15] tracking-tight">{panelTitle}</h2>
              {panelBody ? <p className="mt-3 max-w-sm text-sm leading-6 text-white/65">{panelBody}</p> : null}
            </div>
            <ul className="mt-10 space-y-6">
              {highlights.map(({ icon: Icon, title, note }) => (
                <li key={title} className="flex items-start gap-4">
                  <Icon size={22} stroke={1.6} className="mt-0.5 shrink-0 text-white/80" />
                  <div>
                    <p className="text-[15px] font-semibold text-white">{title}</p>
                    <p className="mt-0.5 text-[13px] leading-5 text-white/55">{note}</p>
                  </div>
                </li>
              ))}
            </ul>
            <p className="mt-8 text-[13px] text-white/60">{panelFooter}</p>
          </aside>
          <section className="flex min-w-0 items-center justify-center px-4 py-7 sm:px-10 lg:px-12">
            <div className="w-full max-w-[380px]">
              <div className="mb-8 flex items-center">
                <img src="/logos/clubviyo-horizontal-color.png" alt="ClubViYo" className="h-9 w-auto object-contain" />
              </div>
              {children}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}

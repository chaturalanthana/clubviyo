import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Dashboard, DashboardPerformancePoint } from '@cluberp/shared';
import { CompactMoneyText, EmptyState, ErrorState, LoadingState, formatCompactMoney } from '@cluberp/ui';
import { api } from '../api.js';
import { ExpenseDonutChart, PerformanceChart } from '../dashboard-charts.js';

function parseNum(value: string | number | null | undefined) {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatMonthLabel(label: string) {
  const match = label.match(/^(\d{4})-(\d{2})$/);
  if (match) {
    const month = MONTH_SHORT[Number(match[2]) - 1] ?? '';
    if (month) return `${month} ${match[1]!.slice(2)}`;
  }
  return label;
}

function NetCashflowBarChart({ points }: { points: DashboardPerformancePoint[] }) {
  const bars = points.map((p) => {
    const income = parseNum(p.collections);
    const expenses = parseNum(p.expenses);
    return { label: p.label, net: income - expenses };
  });
  const maxAbs = Math.max(1, ...bars.map((b) => Math.abs(b.net)));
  const hasAny = bars.some((b) => b.net !== 0);

  if (!hasAny) {
    return (
      <div className="flex h-48 items-center justify-center text-sm text-[var(--color-muted)]">
        No monthly cashflow recorded yet.
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-[340px] flex-1 flex-col justify-between pt-4">
      <div className="grid flex-1 grid-cols-6 items-end gap-4 px-2 pb-2">
        {bars.map((bar) => {
          const pct = Math.max(8, Math.round((Math.abs(bar.net) / maxAbs) * 100));
          const positive = bar.net >= 0;
          return (
            <div key={bar.label} className="flex h-full flex-col items-center justify-end gap-2">
              <span
                className={`text-xs font-semibold tabular-nums ${
                  bar.net === 0
                    ? 'text-[var(--color-muted)]'
                    : positive
                      ? 'text-emerald-600'
                      : 'text-rose-600'
                }`}
              >
                {bar.net === 0 ? '0' : `${positive ? '+' : '-'}${formatCompactMoney(Math.abs(bar.net))}`}
              </span>
              <div className="flex min-h-[240px] w-full flex-1 items-end justify-center rounded-xl bg-[var(--color-bg)]/70 p-2">
                <div
                  className={`w-full max-w-[48px] rounded-lg transition-all ${
                    bar.net === 0
                      ? 'bg-slate-200'
                      : positive
                        ? 'bg-gradient-to-t from-emerald-500 to-teal-400'
                        : 'bg-gradient-to-t from-rose-500 to-orange-400'
                  }`}
                  style={{ height: `${bar.net === 0 ? 5 : pct}%` }}
                  title={`${formatMonthLabel(bar.label)}: ${positive ? '+' : '-'}${formatCompactMoney(Math.abs(bar.net))}`}
                />
              </div>
              <span className="text-xs font-medium text-[var(--color-muted)]">{formatMonthLabel(bar.label)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function AttendanceRing({ rate }: { rate: number }) {
  const clamped = Math.max(0, Math.min(100, Math.round(rate)));
  const r = 56;
  const c = 2 * Math.PI * r;
  const offset = c - (clamped / 100) * c;

  return (
    <div className="relative flex h-44 w-44 shrink-0 items-center justify-center">
      <svg viewBox="0 0 140 140" className="h-full w-full -rotate-90">
        <circle cx="70" cy="70" r={r} fill="none" stroke="var(--color-line)" strokeWidth="13" />
        <circle
          cx="70"
          cy="70"
          r={r}
          fill="none"
          stroke="url(#cluberp-att-grad)"
          strokeWidth="13"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
        />
        <defs>
          <linearGradient id="cluberp-att-grad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#3b82f6" />
            <stop offset="100%" stopColor="#14b8a6" />
          </linearGradient>
        </defs>
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-4xl font-extrabold tracking-tight text-[var(--color-ink)]">{clamped}%</span>
        <span className="mt-0.5 text-xs font-semibold uppercase tracking-wider text-[var(--color-muted)]">Attendance</span>
      </div>
    </div>
  );
}

export function DashboardPage() {
  const [chartView, setChartView] = useState<'trend' | 'cashflow'>('trend');
  const query = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => api<Dashboard>('/v1/dashboard'),
  });
  if (query.isLoading) return <LoadingState />;
  if (query.error) return <ErrorState title="Could not load dashboard" detail={query.error.message} />;
  const data = query.data;
  if (!data) return <EmptyState title="No dashboard data" />;

  const monthIncomeNum = parseNum(data.monthIncome);
  const monthExpenseNum = parseNum(data.monthExpenses);
  const savingsRatio =
    monthIncomeNum > 0 ? Math.max(0, Math.min(100, Math.round(((monthIncomeNum - monthExpenseNum) / monthIncomeNum) * 100))) : 0;
  const expenseRatio =
    monthIncomeNum > 0 ? Math.max(0, Math.min(100, Math.round((monthExpenseNum / monthIncomeNum) * 100))) : 0;

  return (
    <div className="mx-auto w-full max-w-[1200px] space-y-6 pb-8">
      <h1 className="text-3xl font-extrabold tracking-tight text-[var(--color-ink)]">Dashboard</h1>

      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <section className="rounded-2xl border border-[var(--color-line)] bg-[var(--color-surface)] p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[var(--color-muted)]">Active members</span>
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4" aria-hidden>
                <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                <path d="M16 3.13a4 4 0 0 1 0 7.75" />
              </svg>
            </span>
          </div>
          <p className="mt-3 text-2xl font-extrabold tracking-tight text-[var(--color-ink)]">{data.activeMembers}</p>
        </section>

        <section className="rounded-2xl border border-[var(--color-line)] bg-[var(--color-surface)] p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[var(--color-muted)]">Month income</span>
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4" aria-hidden>
                <polyline points="23 6 13.5 15.5 8.5 10.5 1 18" />
                <polyline points="17 6 23 6 23 12" />
              </svg>
            </span>
          </div>
          <p className="mt-3 text-2xl font-extrabold tracking-tight text-emerald-700">
            <CompactMoneyText value={data.monthIncome} />
          </p>
        </section>

        <section className="rounded-2xl border border-[var(--color-line)] bg-[var(--color-surface)] p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[var(--color-muted)]">Month expenses</span>
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4" aria-hidden>
                <polyline points="23 18 13.5 8.5 8.5 13.5 1 6" />
                <polyline points="17 18 23 18 23 12" />
              </svg>
            </span>
          </div>
          <p className="mt-3 text-2xl font-extrabold tracking-tight text-rose-600">
            <CompactMoneyText value={data.monthExpenses} />
          </p>
        </section>

        <section className="rounded-2xl border border-blue-200/80 bg-gradient-to-br from-blue-50/70 to-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-blue-700">Net balance</span>
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-blue-600 text-white">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4" aria-hidden>
                <rect x="2" y="5" width="20" height="14" rx="2" />
                <line x1="2" y1="10" x2="22" y2="10" />
              </svg>
            </span>
          </div>
          <p className="mt-3 text-2xl font-extrabold tracking-tight text-[var(--color-ink)]">
            <CompactMoneyText value={data.netBalance} />
          </p>
        </section>

        <section className="rounded-2xl border border-[var(--color-line)] bg-[var(--color-surface)] p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[var(--color-muted)]">Member donations</span>
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-violet-50 text-violet-600">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden>
                <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
              </svg>
            </span>
          </div>
          <p className="mt-3 text-2xl font-extrabold tracking-tight text-violet-700">
            <CompactMoneyText value={data.memberDonations ?? '0'} />
          </p>
        </section>
      </div>

      {/* Charts */}
      <div className="grid gap-5 lg:grid-cols-12">
        <section className="flex flex-col rounded-2xl border border-[var(--color-line)] bg-[var(--color-surface)] p-5 shadow-sm lg:col-span-7">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 rounded-full border border-[var(--color-line)] bg-[var(--color-bg)] p-1">
              <button
                type="button"
                onClick={() => setChartView('trend')}
                className={`rounded-full px-4 py-1.5 text-sm font-bold transition-colors ${
                  chartView === 'trend'
                    ? 'bg-[var(--color-ink)] text-white'
                    : 'text-[var(--color-muted)] hover:text-[var(--color-ink)]'
                }`}
              >
                Income vs expenses
              </button>
              <button
                type="button"
                onClick={() => setChartView('cashflow')}
                className={`rounded-full px-4 py-1.5 text-sm font-bold transition-colors ${
                  chartView === 'cashflow'
                    ? 'bg-[var(--color-ink)] text-white'
                    : 'text-[var(--color-muted)] hover:text-[var(--color-ink)]'
                }`}
              >
                Net cashflow
              </button>
            </div>
            <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
              {savingsRatio}% net margin
            </span>
          </div>
          <div className="flex min-h-[360px] flex-1 flex-col justify-center">
            {chartView === 'trend' ? (
              <PerformanceChart points={data.performance} />
            ) : (
              <NetCashflowBarChart points={data.performance} />
            )}
          </div>
        </section>

        <div className="flex flex-col gap-5 lg:col-span-5">
          <section className="rounded-2xl border border-[var(--color-line)] bg-[var(--color-surface)] p-5 shadow-sm">
            <h2 className="mb-3 text-lg font-extrabold tracking-tight text-[var(--color-ink)]">Expense mix</h2>
            <ExpenseDonutChart slices={data.expenseSlices} />
          </section>

          <section className="flex flex-1 flex-col rounded-2xl border border-[var(--color-line)] bg-[var(--color-surface)] p-5 shadow-sm">
            <h2 className="mb-4 text-lg font-extrabold tracking-tight text-[var(--color-ink)]">Club health &amp; attendance</h2>
            <div className="flex flex-1 flex-col items-center justify-center gap-6 sm:flex-row">
              <AttendanceRing rate={data.attendanceRate} />
              <div className="w-full flex-1 space-y-5">
                <div>
                  <div className="mb-2 flex items-baseline justify-between">
                    <span className="text-sm font-semibold text-[var(--color-muted)]">Expense ratio</span>
                    <span className="text-base font-extrabold text-[var(--color-ink)]">{expenseRatio}%</span>
                  </div>
                  <div className="h-3.5 w-full overflow-hidden rounded-full bg-[var(--color-bg)]">
                    <div className="h-full rounded-full bg-rose-500 transition-all" style={{ width: `${expenseRatio}%` }} />
                  </div>
                </div>
                <div>
                  <div className="mb-2 flex items-baseline justify-between">
                    <span className="text-sm font-semibold text-[var(--color-muted)]">Net retention</span>
                    <span className="text-base font-extrabold text-emerald-700">{savingsRatio}%</span>
                  </div>
                  <div className="h-3.5 w-full overflow-hidden rounded-full bg-[var(--color-bg)]">
                    <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${savingsRatio}%` }} />
                  </div>
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

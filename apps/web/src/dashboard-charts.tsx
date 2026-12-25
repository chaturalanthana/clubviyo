import { useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import type { DashboardExpenseSlice, DashboardPerformancePoint, PosDashboardHourlyPoint } from '@cluberp/shared';
import { formatCompactMoney, formatCompactNumber, formatMoney } from '@cluberp/ui';

const PERFORMANCE_SERIES = [
  { key: 'turnover' as const, label: 'Turnover', color: '#f59e0b' },
  { key: 'collections' as const, label: 'Collections', color: '#14b8a6' },
  { key: 'expenses' as const, label: 'Expenses', color: '#ef4444' },
];

function parseAmount(value: string) {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function maxSeries(points: DashboardPerformancePoint[], keys: Array<keyof DashboardPerformancePoint>) {
  let max = 0;
  for (const point of points) {
    for (const key of keys) {
      if (key === 'label') continue;
      max = Math.max(max, parseAmount(String(point[key])));
    }
  }
  return max;
}

function niceChartMax(rawMax: number) {
  if (rawMax <= 0) return 1;
  const exponent = 10 ** Math.floor(Math.log10(rawMax));
  const fraction = rawMax / exponent;
  const niceFraction = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10;
  return niceFraction * exponent;
}

function formatAxisValue(value: number) {
  return formatCompactNumber(value);
}

function seriesPoints(
  values: number[],
  plotLeft: number,
  plotWidth: number,
  plotTop: number,
  plotHeight: number,
  max: number,
) {
  if (values.length === 0) return [];
  const step = values.length > 1 ? plotWidth / (values.length - 1) : 0;
  return values.map((value, index) => ({
    x: plotLeft + index * step,
    y: plotTop + plotHeight - (value / max) * plotHeight,
    value,
  }));
}

function smoothLinePath(points: Array<{ x: number; y: number }>, tension = 0.32) {
  if (points.length === 0) return '';
  if (points.length === 1) {
    const point = points[0];
    return point ? `M ${point.x} ${point.y}` : '';
  }
  if (points.length === 2) {
    const first = points[0];
    const second = points[1];
    return first && second ? `M ${first.x} ${first.y} L ${second.x} ${second.y}` : '';
  }

  let path = `M ${points[0]!.x} ${points[0]!.y}`;
  for (let index = 0; index < points.length - 1; index += 1) {
    const previous = points[index - 1] ?? points[index]!;
    const current = points[index]!;
    const next = points[index + 1]!;
    const after = points[index + 2] ?? next;
    const cp1x = current.x + (next.x - previous.x) * tension;
    const cp1y = current.y + (next.y - previous.y) * tension;
    const cp2x = next.x - (after.x - current.x) * tension;
    const cp2y = next.y - (after.y - current.y) * tension;
    path += ` C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${next.x} ${next.y}`;
  }
  return path;
}

function smoothAreaPath(
  points: Array<{ x: number; y: number }>,
  baseline: number,
  tension = 0.32,
) {
  if (points.length === 0) return '';
  const start = points[0];
  const end = points[points.length - 1];
  if (!start || !end) return '';
  return `${smoothLinePath(points, tension)} L ${end.x} ${baseline} L ${start.x} ${baseline} Z`;
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function shortMonthLabel(label: string) {
  const match = label.match(/^(\d{4})-(\d{2})$/);
  if (match) {
    const month = MONTH_SHORT[Number(match[2]) - 1] ?? '';
    return month ? `${month} ${match[1]!.slice(2)}` : label;
  }
  return label.replace(/\s+\d{4}$/, '');
}

type ChartHover = {
  index: number;
  pointerX: number;
  pointerY: number;
};

export function PerformanceChart({ points }: { points: DashboardPerformancePoint[] }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<ChartHover | null>(null);

  const width = 760;
  const height = 380;
  const padding = { top: 18, right: 18, bottom: 38, left: 58 };
  const plotWidth = width - padding.left - padding.right;
  const plotHeight = height - padding.top - padding.bottom;
  const plotBottom = padding.top + plotHeight;
  const rawMax = maxSeries(points, ['turnover', 'collections', 'expenses']);
  const max = niceChartMax(rawMax);
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => ({
    ratio,
    value: max * ratio,
    y: plotBottom - ratio * plotHeight,
  }));

  const turnoverValues = points.map((point) => parseAmount(point.turnover));
  const collectionsValues = points.map((point) => parseAmount(point.collections));
  const expensesValues = points.map((point) => parseAmount(point.expenses));

  const turnover = seriesPoints(turnoverValues, padding.left, plotWidth, padding.top, plotHeight, max);
  const collections = seriesPoints(
    collectionsValues,
    padding.left,
    plotWidth,
    padding.top,
    plotHeight,
    max,
  );
  const expenses = seriesPoints(expensesValues, padding.left, plotWidth, padding.top, plotHeight, max);
  const step = points.length > 1 ? plotWidth / (points.length - 1) : plotWidth;

  const handlePointerMove = (event: ReactMouseEvent<SVGRectElement>) => {
    const svg = event.currentTarget.ownerSVGElement;
    const container = containerRef.current;
    if (!svg || !container || points.length === 0) return;

    const svgRect = svg.getBoundingClientRect();
    const scaleX = svg.viewBox.baseVal.width / svgRect.width;
    const svgX = (event.clientX - svgRect.left) * scaleX;
    const relativeX = svgX - padding.left;
    const index =
      points.length === 1 ? 0 : Math.round(Math.max(0, Math.min(plotWidth, relativeX)) / step);

    setHover({
      index,
      pointerX: event.clientX - container.getBoundingClientRect().left,
      pointerY: event.clientY - container.getBoundingClientRect().top,
    });
  };

  const handlePointerLeave = () => {
    setHover(null);
  };

  const activePoint = hover ? points[hover.index] : null;
  const activeX = hover ? turnover[hover.index]?.x ?? padding.left : null;
  const tooltipWidth = 210;
  const tooltipHeight = 132;
  const containerWidth = containerRef.current?.clientWidth ?? width;
  const containerHeight = containerRef.current?.clientHeight ?? height + 40;
  const tooltipLeft = hover
    ? Math.min(
        Math.max(8, hover.pointerX + 14),
        containerWidth - tooltipWidth - 8,
      )
    : 0;
  const tooltipTop = hover
    ? Math.min(
        Math.max(8, hover.pointerY + 14),
        containerHeight - tooltipHeight - 8,
      )
    : 0;

  return (
    <div ref={containerRef} className="ibilz-dashboard-chart">
      <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full" role="img" aria-label="Performance chart">
        <defs>
          <linearGradient id="turnoverFill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#f59e0b" stopOpacity="0.02" />
          </linearGradient>
          <linearGradient id="collectionsFill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#14b8a6" stopOpacity="0.24" />
            <stop offset="100%" stopColor="#14b8a6" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {yTicks.map((tick) => (
          <g key={tick.ratio}>
            <line
              x1={padding.left}
              x2={width - padding.right}
              y1={tick.y}
              y2={tick.y}
              stroke="#eef2f7"
              strokeWidth={1}
            />
            <text
              x={padding.left - 10}
              y={tick.y + 4}
              fill="#94a3b8"
              fontSize={11}
              fontWeight={500}
              textAnchor="end"
            >
              {formatAxisValue(tick.value)}
            </text>
          </g>
        ))}

        <path d={smoothAreaPath(turnover, plotBottom)} fill="url(#turnoverFill)" />
        <path
          d={smoothLinePath(turnover)}
          fill="none"
          stroke="#f59e0b"
          strokeWidth={3}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d={smoothAreaPath(collections, plotBottom)} fill="url(#collectionsFill)" />
        <path
          d={smoothLinePath(collections)}
          fill="none"
          stroke="#14b8a6"
          strokeWidth={3}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d={smoothLinePath(expenses)}
          fill="none"
          stroke="#ef4444"
          strokeWidth={2.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {hover && activeX !== null ? (
          <>
            <line
              x1={activeX}
              x2={activeX}
              y1={padding.top}
              y2={plotBottom}
              stroke="#cbd5e1"
              strokeWidth={1}
              strokeDasharray="4 4"
            />
            {[turnover, collections, expenses].map((series, seriesIndex) => {
              const point = series[hover.index];
              if (!point) return null;
              const color = PERFORMANCE_SERIES[seriesIndex]?.color ?? '#64748b';
              return (
                <circle
                  key={color}
                  cx={point.x}
                  cy={point.y}
                  r={5}
                  fill="#fff"
                  stroke={color}
                  strokeWidth={2.5}
                />
              );
            })}
          </>
        ) : null}

        {points.map((point, index) => {
          const x = turnover[index]?.x ?? padding.left;
          return (
            <text
              key={point.label}
              x={x}
              y={height - 8}
              fill="#94a3b8"
              fontSize={11}
              fontWeight={500}
              textAnchor={index === 0 ? 'start' : index === points.length - 1 ? 'end' : 'middle'}
            >
              {shortMonthLabel(point.label)}
            </text>
          );
        })}

        <rect
          x={padding.left}
          y={padding.top}
          width={plotWidth}
          height={plotHeight}
          fill="transparent"
          onMouseMove={handlePointerMove}
          onMouseLeave={handlePointerLeave}
        />
      </svg>

      {hover && activePoint ? (
        <div
          className="ibilz-dashboard-chart__tooltip"
          style={{ left: tooltipLeft, top: tooltipTop }}
        >
          <p className="ibilz-dashboard-chart__tooltip-title">{shortMonthLabel(activePoint.label)}</p>
          {PERFORMANCE_SERIES.map((series) => (
            <div key={series.key} className="ibilz-dashboard-chart__tooltip-row">
              <span className="ibilz-dashboard-chart__tooltip-label">
                <i style={{ background: series.color }} />
                {series.label}
              </span>
              <span className="ibilz-dashboard-chart__tooltip-value">
                {formatCompactMoney(activePoint[series.key])}
              </span>
            </div>
          ))}
        </div>
      ) : null}

      <div className="ibilz-dashboard-chart__legend">
        {PERFORMANCE_SERIES.map((series) => (
          <span key={series.key}>
            <i style={{ background: series.color }} /> {series.label}
          </span>
        ))}
      </div>
    </div>
  );
}

function sliceColor(index: number) {
  const hue = Math.round((index * 137.508) % 360);
  const lightness = 46 + (index % 3) * 7;
  return `hsl(${hue} 68% ${lightness}%)`;
}

function shareLabel(fraction: number, many: boolean) {
  const percent = fraction * 100;
  if (percent > 0 && percent < 0.1) return '<0.1%';
  if (many || percent < 10) return `${percent.toFixed(1)}%`;
  return `${Math.round(percent)}%`;
}

export function ExpenseDonutChart({
  slices,
  ariaLabel = 'Expense breakdown',
  exact = false,
  showLegend = false,
}: {
  slices: DashboardExpenseSlice[];
  ariaLabel?: string;
  exact?: boolean;
  showLegend?: boolean;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<{ index: number; pointerX: number; pointerY: number } | null>(
    null,
  );

  const segments = slices.map((slice, index) => ({
    label: slice.label,
    amount: slice.amount,
    amountNum: parseAmount(slice.amount),
    color: sliceColor(index),
  }));
  const totalAmount = segments.reduce((sum, segment) => sum + segment.amountNum, 0) || 1;
  const many = segments.length > 12;
  const enriched = segments.map((segment) => ({
    ...segment,
    fraction: segment.amountNum / totalAmount,
  }));

  const radius = 58;
  const strokeWidth = 28;
  const hitStrokeWidth = 40;
  const circumference = 2 * Math.PI * radius;
  const sliceGap = enriched.length <= 1 ? 0 : enriched.length > 24 ? 0.7 : 2;
  let offset = 0;

  const setHoverFromEvent = (index: number, event: ReactMouseEvent) => {
    const container = containerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    setHover({
      index,
      pointerX: event.clientX - rect.left,
      pointerY: event.clientY - rect.top,
    });
  };

  const clearHover = () => {
    setHover(null);
  };

  const activeSlice = hover ? enriched[hover.index] : null;
  const tooltipWidth = 196;
  const tooltipHeight = 88;
  const containerWidth = containerRef.current?.clientWidth ?? 320;
  const containerHeight = containerRef.current?.clientHeight ?? 220;
  const tooltipLeft = hover
    ? Math.min(Math.max(8, hover.pointerX + 14), containerWidth - tooltipWidth - 8)
    : 0;
  const tooltipTop = hover
    ? Math.min(Math.max(8, hover.pointerY + 14), containerHeight - tooltipHeight - 8)
    : 0;

  return (
    <div ref={containerRef} className="ibilz-dashboard-donut">
      <div className="ibilz-dashboard-donut__chart">
        <svg viewBox="0 0 160 160" className="ibilz-dashboard-donut__svg" role="img" aria-label={ariaLabel}>
          <circle
            cx="80"
            cy="80"
            r={radius}
            fill="none"
            stroke="#eef2f7"
            strokeWidth={strokeWidth}
          />
          {enriched.map((segment, index) => {
            const raw = segment.fraction * circumference;
            const dash = raw > sliceGap ? raw - sliceGap : raw;
            const isActive = hover === null || hover.index === index;
            const circle = (
              <g key={`${index}-${segment.label}`}>
                <circle
                  cx="80"
                  cy="80"
                  r={radius}
                  fill="none"
                  stroke={segment.color}
                  strokeWidth={hover?.index === index ? strokeWidth + 3 : strokeWidth}
                  strokeLinecap="butt"
                  strokeDasharray={`${dash} ${circumference - dash}`}
                  strokeDashoffset={-offset}
                  opacity={isActive ? 1 : 0.22}
                  transform="rotate(-90 80 80)"
                  style={{ transition: 'opacity 160ms ease, stroke-width 160ms ease' }}
                />
                <circle
                  cx="80"
                  cy="80"
                  r={radius}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={hitStrokeWidth}
                  strokeDasharray={`${dash} ${circumference - dash}`}
                  strokeDashoffset={-offset}
                  transform="rotate(-90 80 80)"
                  onMouseEnter={(event) => setHoverFromEvent(index, event)}
                  onMouseMove={(event) => setHoverFromEvent(index, event)}
                  onMouseLeave={clearHover}
                />
              </g>
            );
            offset += dash + sliceGap;
            return circle;
          })}
        </svg>
        <div className="ibilz-dashboard-donut__center">
          <strong className="ibilz-dashboard-donut__center-value">
            {exact ? formatMoney(String(totalAmount)) : formatCompactMoney(String(totalAmount))}
          </strong>
        </div>
      </div>
      {showLegend ? (
        <div className="ibilz-dashboard-chart__legend mt-4">
          {enriched.map((segment, index) => (
            <span key={`${index}-${segment.label}`}>
              <i style={{ background: segment.color }} /> {segment.label}
            </span>
          ))}
        </div>
      ) : null}

      {hover && activeSlice ? (
        <div
          className="ibilz-dashboard-chart__tooltip is-compact"
          style={{ left: tooltipLeft, top: tooltipTop }}
        >
          <p className="ibilz-dashboard-chart__tooltip-title">{activeSlice.label}</p>
          <div className="ibilz-dashboard-chart__tooltip-row">
            <span className="ibilz-dashboard-chart__tooltip-label">
              <i style={{ background: activeSlice.color }} />
              Amount
            </span>
            <span className="ibilz-dashboard-chart__tooltip-value">
              {exact ? formatMoney(activeSlice.amount) : formatCompactMoney(activeSlice.amount)}
            </span>
          </div>
          <div className="ibilz-dashboard-chart__tooltip-row">
            <span className="ibilz-dashboard-chart__tooltip-label">Share</span>
            <span className="ibilz-dashboard-chart__tooltip-value">
              {shareLabel(activeSlice.fraction, many)}
            </span>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function CollectionBarChart({ paid, due }: { paid: string; due: string }) {
  const paidAmount = parseAmount(paid);
  const dueAmount = parseAmount(due);
  const total = paidAmount + dueAmount || 1;
  const paidPct = Math.round((paidAmount / total) * 100);
  const duePct = 100 - paidPct;

  return (
    <div className="ibilz-dashboard-collection">
      <div className="ibilz-dashboard-collection__bar">
        <span className="is-paid" style={{ width: `${paidPct}%` }} />
        <span className="is-due" style={{ width: `${duePct}%` }} />
      </div>
      <div className="ibilz-dashboard-collection__labels">
        <span>Paid {paidPct}%</span>
        <span>Due {duePct}%</span>
      </div>
      <div className="ibilz-dashboard-chart__legend mt-4">
        <span><i style={{ background: '#3b82f6' }} /> Paid amount</span>
        <span><i style={{ background: '#14b8a6' }} /> Due amount</span>
      </div>
    </div>
  );
}

export function HourlyBarChart({ points }: { points: PosDashboardHourlyPoint[] }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<ChartHover | null>(null);

  const width = 760;
  const height = 148;
  const padding = { top: 14, right: 12, bottom: 32, left: 64 };
  const plotWidth = width - padding.left - padding.right;
  const plotHeight = height - padding.top - padding.bottom;
  const plotBottom = padding.top + plotHeight;
  const values = points.map((point) => parseAmount(point.amount));
  const max = niceChartMax(Math.max(...values, 0));
  const plotted = seriesPoints(values, padding.left, plotWidth, padding.top, plotHeight, max);
  const step = points.length > 1 ? plotWidth / (points.length - 1) : plotWidth;
  const yTicks = [0, 0.5, 1].map((ratio) => ({
    ratio,
    value: max * ratio,
    y: plotBottom - ratio * plotHeight,
  }));

  const handlePointerMove = (event: ReactMouseEvent<SVGRectElement>) => {
    const svg = event.currentTarget.ownerSVGElement;
    const container = containerRef.current;
    if (!svg || !container || points.length === 0) return;
    const svgRect = svg.getBoundingClientRect();
    const scaleX = svg.viewBox.baseVal.width / svgRect.width;
    const relativeX = (event.clientX - svgRect.left) * scaleX - padding.left;
    const index =
      points.length === 1 ? 0 : Math.round(Math.max(0, Math.min(plotWidth, relativeX)) / step);
    setHover({
      index,
      pointerX: event.clientX - container.getBoundingClientRect().left,
      pointerY: event.clientY - container.getBoundingClientRect().top,
    });
  };

  const active = hover ? points[hover.index] : null;
  const activePlot = hover ? plotted[hover.index] : null;
  const tooltipLeft = hover
    ? Math.min(Math.max(8, hover.pointerX + 14), (containerRef.current?.clientWidth ?? width) - 168)
    : 0;
  const tooltipTop = hover ? Math.max(8, hover.pointerY - 56) : 0;

  return (
    <div ref={containerRef} className="ibilz-dashboard-chart ibilz-pos-hourly">
      <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full" role="img" aria-label="Hourly sales">
        <defs>
          <linearGradient id="hourlyFill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#2563eb" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#2563eb" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {yTicks.map((tick) => (
          <g key={tick.ratio}>
            <line
              x1={padding.left}
              x2={width - padding.right}
              y1={tick.y}
              y2={tick.y}
              stroke="#eef2f7"
              strokeWidth={1}
            />
            <text x={padding.left - 8} y={tick.y + 4} fill="#94a3b8" fontSize={11} textAnchor="end">
              {new Intl.NumberFormat('en-LK', { maximumFractionDigits: 0 }).format(tick.value)}
            </text>
          </g>
        ))}
        <path d={smoothAreaPath(plotted, plotBottom)} fill="url(#hourlyFill)" />
        <path
          d={smoothLinePath(plotted)}
          fill="none"
          stroke="#2563eb"
          strokeWidth={2.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {points.map((point, index) =>
          (point.hour ?? index) % 3 === 0 ? (
            <text
              key={point.hour ?? index}
              x={plotted[index]?.x ?? padding.left}
              y={height - 8}
              fill="#94a3b8"
              fontSize={11}
              textAnchor={index === 0 ? 'start' : index === points.length - 1 ? 'end' : 'middle'}
            >
              {point.label}
            </text>
          ) : null,
        )}
        {activePlot ? (
          <>
            <line
              x1={activePlot.x}
              x2={activePlot.x}
              y1={padding.top}
              y2={plotBottom}
              stroke="#2563eb"
              strokeOpacity={0.25}
            />
            <circle cx={activePlot.x} cy={activePlot.y} r={4.5} fill="#2563eb" />
            <circle cx={activePlot.x} cy={activePlot.y} r={8} fill="#2563eb" fillOpacity={0.16} />
          </>
        ) : null}
        <rect
          x={padding.left}
          y={padding.top}
          width={plotWidth}
          height={plotHeight}
          fill="transparent"
          onMouseMove={handlePointerMove}
          onMouseLeave={() => setHover(null)}
        />
      </svg>
      {hover && active ? (
        <div className="ibilz-dashboard-chart__tooltip is-compact" style={{ left: tooltipLeft, top: tooltipTop }}>
          <p className="ibilz-dashboard-chart__tooltip-title">{active.label}</p>
          <div className="ibilz-dashboard-chart__tooltip-row">
            <span className="ibilz-dashboard-chart__tooltip-label">
              <i style={{ background: '#2563eb' }} />
              Sales
            </span>
            <span className="ibilz-dashboard-chart__tooltip-value">{formatMoney(active.amount)}</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}

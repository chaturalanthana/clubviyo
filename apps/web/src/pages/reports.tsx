import { useEffect, useMemo, useState } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Button, DataTable, FilterBar, PageHeader, StatusBadge, type Column } from '@cluberp/ui';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { api } from '../api.js';
import { itemsAsList } from '../list-response.js';
import { useListPaging } from '../use-list-paging.js';

export const REPORTS = [
  { key: 'income-expense', label: 'Income vs expense', description: 'All income receipts and expense vouchers with totals.' },
  { key: 'arrears', label: 'Outstanding subscriptions', description: 'Unpaid subscription dues and how long they are overdue.' },
  { key: 'membership', label: 'Membership summary', description: 'Every member with plan and subscription status.' },
  { key: 'attendance', label: 'Attendance', description: 'Training attendance by session and player.' },
  { key: 'injuries', label: 'Injury register', description: 'Player injuries, severity and expected return.' },
  { key: 'fixtures', label: 'Fixtures and results', description: 'Fixtures, scores and match outcomes.' },
] as const;

type ReportColumn = { key: string; label: string; align?: 'left' | 'right'; kind?: 'text' | 'money' | 'status' | 'date' };
type ReportRow = Record<string, string | number | null>;
type ReportResult = { columns: ReportColumn[]; rows: ReportRow[]; summary: { label: string; value: string }[] };

function cellText(value: string | number | null | undefined) {
  return value === null || value === undefined ? '' : String(value);
}

function download(content: BlobPart, type: string, fileName: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

function exportCsv(fileName: string, columns: ReportColumn[], rows: ReportRow[]) {
  const escape = (value: string) => (/[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);
  const lines = [
    columns.map((column) => escape(column.label)).join(','),
    ...rows.map((row) => columns.map((column) => escape(cellText(row[column.key]))).join(',')),
  ];
  download(`\uFEFF${lines.join('\r\n')}`, 'text/csv;charset=utf-8', `${fileName}.csv`);
}

function exportExcel(fileName: string, title: string, columns: ReportColumn[], rows: ReportRow[]) {
  const xml = (value: string) =>
    value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const cell = (column: ReportColumn, value: string | number | null) => {
    const text = cellText(value);
    const numeric = column.kind === 'money' || typeof value === 'number';
    if (numeric && text !== '' && !Number.isNaN(Number(text))) {
      return `<Cell${column.kind === 'money' ? ' ss:StyleID="money"' : ''}><Data ss:Type="Number">${Number(text)}</Data></Cell>`;
    }
    return `<Cell><Data ss:Type="String">${xml(text)}</Data></Cell>`;
  };
  const workbook = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
<Styles>
<Style ss:ID="header"><Font ss:Bold="1"/><Interior ss:Color="#E2E8F0" ss:Pattern="Solid"/></Style>
<Style ss:ID="money"><NumberFormat ss:Format="#,##0.00"/></Style>
</Styles>
<Worksheet ss:Name="${xml(title.slice(0, 31))}">
<Table>
<Row>${columns.map((column) => `<Cell ss:StyleID="header"><Data ss:Type="String">${xml(column.label)}</Data></Cell>`).join('')}</Row>
${rows.map((row) => `<Row>${columns.map((column) => cell(column, row[column.key] ?? null)).join('')}</Row>`).join('\n')}
</Table>
</Worksheet>
</Workbook>`;
  download(workbook, 'application/vnd.ms-excel', `${fileName}.xls`);
}

function exportPdf(fileName: string, title: string, result: ReportResult, rows: ReportRow[]) {
  const doc = new jsPDF({ orientation: result.columns.length > 6 ? 'landscape' : 'portrait', unit: 'pt' });
  const brand = getComputedStyle(document.documentElement).getPropertyValue('--color-brand').trim() || '#3D2BFF';
  doc.setFontSize(16);
  doc.text(title, 40, 44);
  doc.setFontSize(9);
  doc.setTextColor(100);
  doc.text(`Generated ${new Date().toLocaleString()}`, 40, 60);
  const summary = result.summary.map((item) => `${item.label}: ${item.value}`).join('    ');
  if (summary) doc.text(summary, 40, 74, { maxWidth: doc.internal.pageSize.getWidth() - 80 });
  autoTable(doc, {
    startY: 88,
    head: [result.columns.map((column) => column.label)],
    body: rows.map((row) => result.columns.map((column) => cellText(row[column.key]))),
    styles: { fontSize: 8, cellPadding: 4 },
    headStyles: { fillColor: brand },
    columnStyles: Object.fromEntries(
      result.columns.map((column, index) => [index, { halign: column.align === 'right' ? 'right' : 'left' }]),
    ),
    margin: { left: 40, right: 40 },
  });
  doc.save(`${fileName}.pdf`);
}

export function ReportsIndexRedirect() {
  return <Navigate to={`/reports/${REPORTS[0].key}`} replace />;
}

export function ReportsPage() {
  const { kind = REPORTS[0].key } = useParams();
  const report = REPORTS.find((item) => item.key === kind);
  const query = useQuery({
    queryKey: ['report', kind],
    queryFn: () => api<ReportResult>(`/v1/reports/${kind}`),
    enabled: Boolean(report),
  });
  const [search, setSearch] = useState('');
  const [applied, setApplied] = useState('');
  const { offset, setOffset, limit, setLimit } = useListPaging();

  useEffect(() => {
    setSearch('');
    setApplied('');
    setOffset(0);
  }, [kind, setOffset]);

  const result = query.data;
  const filteredRows = useMemo(() => {
    const rows = result?.rows ?? [];
    const term = applied.trim().toLowerCase();
    if (!term) return rows;
    return rows.filter((row) => Object.values(row).some((value) => cellText(value).toLowerCase().includes(term)));
  }, [result, applied]);
  const data = useMemo(() => itemsAsList(filteredRows, { limit, offset }), [filteredRows, limit, offset]);

  const columns = useMemo<Column<ReportRow>[]>(
    () =>
      (result?.columns ?? []).map((column) => ({
        id: column.key,
        header: column.label,
        align: column.align,
        cell: (row) => {
          const value = row[column.key];
          if (column.kind === 'status' && value) return <StatusBadge status={String(value)} />;
          if (column.kind === 'money' && value !== null && value !== '') {
            return Number(value).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
          }
          return cellText(value);
        },
      })),
    [result],
  );

  if (!report) return <Navigate to={`/reports/${REPORTS[0].key}`} replace />;

  const fileName = `${report.key}-${new Date().toISOString().slice(0, 10)}`;
  const hasRows = filteredRows.length > 0;

  return (
    <div className="space-y-4">
      <PageHeader title={report.label} />

      {result?.summary.length ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {result.summary.map((item) => (
            <div key={item.label} className="rounded-xl border border-[var(--color-line)] bg-white px-4 py-3">
              <p className="text-xs font-medium text-[var(--color-muted)]">{item.label}</p>
              <p className="mt-1 text-lg font-semibold text-[var(--color-ink)]">{item.value}</p>
            </div>
          ))}
        </div>
      ) : null}

      <FilterBar
        search={search}
        onSearchChange={setSearch}
        placeholder={`Search ${report.label.toLowerCase()}`}
        onSubmit={() => {
          setOffset(0);
          setApplied(search);
        }}
        onReset={() => {
          setSearch('');
          setApplied('');
          setOffset(0);
        }}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" disabled={!hasRows} onClick={() => result && exportCsv(fileName, result.columns, filteredRows)}>
              CSV
            </Button>
            <Button
              variant="secondary"
              disabled={!hasRows}
              onClick={() => result && exportExcel(fileName, report.label, result.columns, filteredRows)}
            >
              Excel
            </Button>
            <Button variant="secondary" disabled={!hasRows} onClick={() => result && exportPdf(fileName, report.label, result, filteredRows)}>
              PDF
            </Button>
          </div>
        }
      />

      <DataTable
        key={report.key}
        tableId={`report-${report.key}`}
        data={data}
        columns={columns}
        loading={query.isLoading}
        error={query.error ? (query.error as Error).message : undefined}
        emptyTitle="No records"
        emptyDetail="This report has no data yet."
        onPageChange={setOffset}
        onLimitChange={setLimit}
        getRowKey={(_row, index) => offset + index}
      />
    </div>
  );
}

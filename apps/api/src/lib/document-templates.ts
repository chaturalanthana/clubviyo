import { jsPDF } from 'jspdf';

export const PAGE_W_PT = 595.28;
export const PAGE_H_PT = 841.89;

export type DocumentKind = 'receipt' | 'voucher' | 'letter';

export const DOCUMENT_KIND_LABEL: Record<DocumentKind, string> = {
  receipt: 'Payment receipt',
  voucher: 'Payment voucher',
  letter: 'Thanking letter',
};

export type TemplateAlign = 'left' | 'center' | 'right';
export type TemplateFont = 'serif' | 'sans';

export type TemplateElement = {
  id: string;
  kind: string;
  x: number;
  y: number;
  w: number;
  h: number;
  fontSize?: number;
  bold?: boolean;
  italic?: boolean;
  align?: TemplateAlign;
  font?: TemplateFont;
  color?: string;
  text?: string;
  thickness?: number;
  rows?: string[];
  imageData?: string;
  imageName?: string;
};

export type DocumentTemplate = { version: 1; elements: TemplateElement[] };

export type CustomDocumentTemplate = {
  id: string;
  name: string;
  template: DocumentTemplate;
};

export type SavedTemplates = Partial<Record<DocumentKind, DocumentTemplate | null>> & {
  custom?: CustomDocumentTemplate[];
};

export type ElementRender = 'text' | 'logo' | 'image' | 'line' | 'table';

type Preset = {
  label: string;
  render: ElementRender;
  multiple?: boolean;
  defaults: Omit<TemplateElement, 'id' | 'kind' | 'x' | 'y'>;
};

export const ELEMENT_PRESETS: Record<string, Preset> = {
  logo: { label: 'Logo', render: 'logo', defaults: { w: 10, h: 7 } },
  image: { label: 'Image', render: 'image', multiple: true, defaults: { w: 22, h: 10 } },
  clubName: {
    label: 'Club name',
    render: 'text',
    defaults: { w: 50, h: 2.6, text: '{clubName}', fontSize: 15, bold: true, font: 'sans' },
  },
  clubAddress: {
    label: 'Club address',
    render: 'text',
    defaults: { w: 50, h: 1.6, text: '{clubAddress}', fontSize: 8.5, font: 'sans', color: '#373737' },
  },
  clubContact: {
    label: 'Phone & email',
    render: 'text',
    defaults: { w: 50, h: 1.6, text: '{clubContact}', fontSize: 8.5, font: 'sans', color: '#373737' },
  },
  title: {
    label: 'Title',
    render: 'text',
    defaults: { w: 60, h: 3.2, text: 'PAYMENT RECEIPT', fontSize: 20, bold: true, font: 'serif' },
  },
  number: {
    label: 'Document no.',
    render: 'text',
    defaults: { w: 26, h: 2.2, text: '{number}', fontSize: 13, bold: true, font: 'serif', align: 'right' },
  },
  date: {
    label: 'Date',
    render: 'text',
    defaults: { w: 26, h: 2, text: '{date}', fontSize: 12, bold: true, font: 'serif', align: 'right' },
  },
  partyName: {
    label: 'Name / payee',
    render: 'text',
    defaults: { w: 50, h: 2, text: '{partyName}', fontSize: 12, font: 'serif' },
  },
  amount: {
    label: 'Amount',
    render: 'text',
    defaults: { w: 35, h: 2, text: '{amount}', fontSize: 12, bold: true, font: 'serif' },
  },
  amountWords: {
    label: 'Amount in words',
    render: 'text',
    defaults: { w: 70, h: 2, text: '{amountWords}', fontSize: 11.5, font: 'serif' },
  },
  method: {
    label: 'Payment method',
    render: 'text',
    defaults: { w: 30, h: 2, text: '{method}', fontSize: 11.5, font: 'serif' },
  },
  purpose: {
    label: 'Purpose',
    render: 'text',
    defaults: { w: 50, h: 2, text: '{purpose}', fontSize: 11.5, font: 'serif' },
  },
  detailsTable: {
    label: 'Details table',
    render: 'table',
    defaults: {
      w: 86.5,
      h: 28,
      fontSize: 11.5,
      font: 'serif',
      rows: ['number', 'date', 'party', 'amount', 'method', 'words', 'purpose'],
    },
  },
  footerNote: {
    label: 'Footer note',
    render: 'text',
    defaults: {
      w: 86.5,
      h: 3.6,
      text: 'This document has been generated electronically and does not require a signature.',
      fontSize: 9.5,
      italic: true,
      font: 'serif',
    },
  },
  generatedAt: {
    label: 'Generated time',
    render: 'text',
    defaults: { w: 50, h: 1.8, text: 'Generated @ {generatedAt}', fontSize: 9.5, font: 'serif' },
  },
  letterBody: {
    label: 'Letter body',
    render: 'text',
    defaults: { w: 84, h: 30, text: 'Dear Sir,', fontSize: 11.5, font: 'serif' },
  },
  signature: {
    label: 'Signature',
    render: 'text',
    multiple: true,
    defaults: {
      w: 37,
      h: 6,
      text: '....................................................\nPresident\n{clubName}',
      fontSize: 10.5,
      font: 'serif',
    },
  },
  text: {
    label: 'Text',
    render: 'text',
    multiple: true,
    defaults: { w: 40, h: 2, text: 'Text', fontSize: 11, font: 'serif' },
  },
  line: {
    label: 'Line',
    render: 'line',
    multiple: true,
    defaults: { w: 86.5, h: 0.8, color: '#F2CF1D', thickness: 3 },
  },
};

export const TABLE_ROWS: Array<{ key: string; label: string }> = [
  { key: 'number', label: 'No#' },
  { key: 'date', label: 'Date' },
  { key: 'party', label: 'Name / payee' },
  { key: 'amount', label: 'Amount' },
  { key: 'method', label: 'Method' },
  { key: 'words', label: 'Amount in words' },
  { key: 'purpose', label: 'Purpose' },
  { key: 'notes', label: 'Notes' },
];

export const TEMPLATE_TOKENS: Array<{ token: string; label: string }> = [
  { token: '{clubName}', label: 'Club name' },
  { token: '{clubAddress}', label: 'Address' },
  { token: '{clubPhone}', label: 'Phone' },
  { token: '{clubEmail}', label: 'Email' },
  { token: '{number}', label: 'Doc no.' },
  { token: '{date}', label: 'Date' },
  { token: '{partyName}', label: 'Name' },
  { token: '{amount}', label: 'Amount' },
  { token: '{amountPrefixed}', label: 'Rs. amount' },
  { token: '{amountWords}', label: 'In words' },
  { token: '{method}', label: 'Method' },
  { token: '{purpose}', label: 'Purpose' },
  { token: '{notes}', label: 'Notes' },
  { token: '{year}', label: 'Year' },
];

export function presetFor(kind: string): Preset {
  return ELEMENT_PRESETS[kind] ?? ELEMENT_PRESETS.text!;
}

export function renderKind(element: TemplateElement): ElementRender {
  return presetFor(element.kind).render;
}

export function elementLabel(element: TemplateElement): string {
  if (element.kind === 'image' && element.imageName) return element.imageName;
  return presetFor(element.kind).label;
}

export function presetsForDocument(kind: DocumentKind): string[] {
  const common = ['logo', 'clubName', 'clubAddress', 'clubContact', 'title', 'number', 'date', 'partyName', 'amount', 'amountWords', 'method', 'purpose'];
  if (kind === 'letter') return [...common, 'letterBody', 'signature', 'image', 'text', 'line'];
  return [...common, 'detailsTable', 'footerNote', 'generatedAt', 'signature', 'image', 'text', 'line'];
}

const px = (pt: number) => Math.round((pt / PAGE_W_PT) * 1000) / 10;
const py = (pt: number) => Math.round((pt / PAGE_H_PT) * 1000) / 10;

function el(id: string, kind: string, box: [number, number, number, number], patch: Partial<TemplateElement> = {}): TemplateElement {
  const preset = presetFor(kind);
  return {
    ...preset.defaults,
    id,
    kind,
    x: px(box[0]),
    y: py(box[1]),
    w: px(box[2]),
    h: py(box[3]),
    ...patch,
  };
}

function receiptLikeDefault(kind: 'receipt' | 'voucher'): DocumentTemplate {
  const isReceipt = kind === 'receipt';
  const elements: TemplateElement[] = [
    el('logo', 'logo', [40, 36, 54, 54]),
    el('clubName', 'clubName', [106, 38, 290, 20]),
    el('clubAddress', 'clubAddress', [106, 60, 290, 13]),
    el('clubContact', 'clubContact', [106, 73, 290, 13]),
    el('number', 'number', [400, 42, 155, 18]),
    el('date', 'date', [400, 62, 155, 16]),
    el('line-top', 'line', [40, 99, 515, 6]),
    el('title', 'title', [40, 118, 515, 26], { text: isReceipt ? 'PAYMENT RECEIPT' : 'PAYMENT VOUCHER' }),
    el('subtitle', 'text', [40, 148, 515, 16], {
      text: isReceipt
        ? 'Thank you for your payment. Your support means a lot to us!'
        : 'Expense payment voucher issued by {clubName}.',
      fontSize: 10.5,
      bold: true,
    }),
    el('detailsTable', 'detailsTable', [40, 172, 515, 230]),
    el('footerNote', 'footerNote', [40, 420, 515, 30], {
      text: isReceipt
        ? 'This receipt has been generated electronically and does not require a signature. If you require a physical receipt, please get in touch with the treasurer of {clubName}.'
        : 'This payment voucher has been generated electronically. If you require a physical voucher, please get in touch with the treasurer of {clubName}.',
    }),
    el('line-bottom', 'line', [40, 458, 515, 6]),
    el('generatedAt', 'generatedAt', [40, 474, 300, 14]),
  ];
  if (!isReceipt) {
    elements.push(
      el('sig-prepared', 'signature', [40, 560, 220, 48], {
        text: '....................................................\nPrepared by',
      }),
      el('sig-approved', 'signature', [320, 560, 220, 48], {
        text: '....................................................\nApproved by',
      }),
    );
  }
  return { version: 1, elements };
}

function letterDefault(): DocumentTemplate {
  return {
    version: 1,
    elements: [
      el('logo', 'logo', [267, 36, 60, 60]),
      el('clubName', 'clubName', [40, 104, 515, 24], { fontSize: 18, align: 'center', color: '#23306B' }),
      el('clubAddress', 'clubAddress', [40, 128, 515, 13], { fontSize: 9, align: 'center', color: '#555C70' }),
      el('clubContact', 'clubContact', [40, 141, 515, 13], { fontSize: 9, align: 'center', color: '#555C70' }),
      el('date', 'date', [48, 190, 220, 16], { fontSize: 11, align: 'left' }),
      el('heading', 'text', [48, 214, 500, 22], { text: '{purpose} by {partyName}', fontSize: 13.5, bold: true }),
      el('letterBody', 'letterBody', [48, 246, 500, 270], {
        text: [
          'Dear Sir,',
          '',
          'We, thank you for your generous donation of {amountPrefixed} as a {purpose} to {clubName} for the development of {clubName} for the {year} season.',
          '',
          'Your support is a beacon of hope and a driving force behind the positive change we are working to achieve. Your contribution is already making a significant impact.',
          '',
          'We are honored to have you as a valued supporter, and we look forward to keeping you informed about the positive changes your donation helps bring about.',
          '',
          'Thank you.',
          'Yours sincerely,',
        ].join('\n'),
      }),
      el('sig-president', 'signature', [48, 600, 220, 50], {
        text: '....................................................\nPresident\n{clubName}',
      }),
      el('sig-secretary', 'signature', [320, 600, 220, 50], {
        text: '....................................................\nTreasurer / Secretary\n{clubName}',
      }),
    ],
  };
}

export function defaultTemplate(kind: DocumentKind): DocumentTemplate {
  return kind === 'letter' ? letterDefault() : receiptLikeDefault(kind);
}

export function resolveTemplate(saved: SavedTemplates | undefined, kind: DocumentKind): DocumentTemplate {
  const stored = saved?.[kind];
  return stored && Array.isArray(stored.elements) ? stored : defaultTemplate(kind);
}

export function newElementId(kind: string) {
  return `${kind}-${Math.random().toString(36).slice(2, 8)}`;
}

export function createElement(kind: string, position?: { x: number; y: number }): TemplateElement {
  const preset = presetFor(kind);
  return {
    ...preset.defaults,
    id: preset.multiple ? newElementId(kind) : kind,
    kind,
    x: position?.x ?? 8,
    y: position?.y ?? 8,
  };
}

export type DocumentData = {
  clubName: string;
  clubAddress: string;
  clubPhone: string;
  clubEmail: string;
  logoData: string | null;
  currency: string;
  number: string;
  date: string;
  partyLabel: string;
  partyName: string;
  amount: string;
  method: string;
  purpose: string;
  notes: string;
};

const ONES = [
  '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
  'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function chunkToWords(n: number): string {
  if (n === 0) return '';
  if (n < 20) return ONES[n]!;
  if (n < 100) return `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}`;
  return `${ONES[Math.floor(n / 100)]} Hundred${n % 100 ? ` ${chunkToWords(n % 100)}` : ''}`;
}

function integerToWords(value: number): string {
  if (!Number.isFinite(value) || value === 0) return 'Zero';
  const scales = ['', 'Thousand', 'Million', 'Billion'];
  let remaining = Math.floor(Math.abs(value));
  const parts: string[] = [];
  let scaleIndex = 0;
  while (remaining > 0 && scaleIndex < scales.length) {
    const chunk = remaining % 1000;
    if (chunk > 0) {
      const label = scales[scaleIndex];
      parts.unshift(label ? `${chunkToWords(chunk)} ${label}` : chunkToWords(chunk));
    }
    remaining = Math.floor(remaining / 1000);
    scaleIndex += 1;
  }
  return parts.join(' ');
}

const RUPEE_CURRENCIES = new Set(['LKR', 'INR', 'PKR', 'NPR']);

export function amountToWords(rawAmount: string, currency: string) {
  const num = Number(String(rawAmount).replace(/,/g, ''));
  const safe = Number.isFinite(num) ? Math.abs(num) : 0;
  const whole = Math.floor(safe);
  const cents = Math.round((safe - whole) * 100);
  const code = currency.toUpperCase();
  const isRupees = RUPEE_CURRENCIES.has(code);
  const wholeText = `${integerToWords(whole)} ${isRupees ? 'Rupees' : code}`;
  return {
    label: isRupees ? 'Rupees' : 'In Words',
    words: cents > 0 ? `${wholeText} and ${integerToWords(cents)} Cents` : wholeText,
  };
}

function formatNumber(rawAmount: string) {
  const num = Number(String(rawAmount).replace(/,/g, ''));
  return Number.isFinite(num)
    ? num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : rawAmount;
}

function formatTimestamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function resolveTokens(data: DocumentData): Record<string, string> {
  const currency = data.currency.toUpperCase();
  const formatted = formatNumber(data.amount);
  const prefix = RUPEE_CURRENCIES.has(currency) ? 'Rs. ' : `${currency} `;
  const words = amountToWords(data.amount, currency);
  return {
    clubName: data.clubName,
    clubAddress: data.clubAddress,
    clubPhone: data.clubPhone,
    clubEmail: data.clubEmail,
    clubContact: [data.clubPhone ? `Telephone: ${data.clubPhone}` : '', data.clubEmail ? `E-mail: ${data.clubEmail}` : '']
      .filter(Boolean)
      .join('  '),
    number: data.number,
    date: data.date,
    partyName: data.partyName,
    partyLabel: data.partyLabel,
    amount: `${formatted} ${currency}`,
    amountPrefixed: `${prefix}${formatted}`,
    amountWords: words.words,
    wordsLabel: words.label,
    method: data.method ? data.method.toUpperCase() : '-',
    purpose: data.purpose || '-',
    notes: data.notes || '',
    year: data.date.slice(0, 4) || String(new Date().getFullYear()),
    currency,
    generatedAt: formatTimestamp(new Date()),
  };
}

export function normalizeTokenSpacing(text: string): string {
  return text.replace(/\{(\w+)\}/g, (match, _key: string, offset: number, full: string) => {
    const before = offset > 0 ? full[offset - 1] : '';
    const afterIndex = offset + match.length;
    const after = afterIndex < full.length ? full[afterIndex] : '';
    const prefix = before && !/\s/.test(before) ? ' ' : '';
    const suffix = after && !/\s/.test(after) ? ' ' : '';
    return `${prefix}${match}${suffix}`;
  });
}

export function fillTokens(text: string, tokens: Record<string, string>) {
  return normalizeTokenSpacing(text).replace(/\{(\w+)\}/g, (match, key: string) =>
    key in tokens ? tokens[key]! : match,
  );
}

export function tableRows(element: TemplateElement, tokens: Record<string, string>): Array<[string, string]> {
  const keys = element.rows ?? presetFor('detailsTable').defaults.rows ?? [];
  const map: Record<string, [string, string]> = {
    number: ['No#', tokens.number ?? ''],
    date: ['Date', tokens.date ?? ''],
    party: [tokens.partyLabel || 'Name', tokens.partyName ?? ''],
    amount: ['Amount', tokens.amount ?? ''],
    method: ['Method', tokens.method ?? ''],
    words: [tokens.wordsLabel || 'In Words', tokens.amountWords ?? ''],
    purpose: ['Purpose', [tokens.purpose !== '-' ? tokens.purpose : '', tokens.notes].filter(Boolean).join(' — ') || '-'],
    notes: ['Notes', tokens.notes || '-'],
  };
  return keys.map((key) => map[key]).filter((row): row is [string, string] => Boolean(row));
}

function hexToRgb(hex: string | undefined, fallback: [number, number, number]): [number, number, number] {
  const value = (hex ?? '').replace('#', '');
  if (!/^[0-9a-f]{6}$/i.test(value)) return fallback;
  return [parseInt(value.slice(0, 2), 16), parseInt(value.slice(2, 4), 16), parseInt(value.slice(4, 6), 16)];
}

function fontStyle(element: TemplateElement) {
  if (element.bold && element.italic) return 'bolditalic';
  if (element.bold) return 'bold';
  if (element.italic) return 'italic';
  return 'normal';
}

export function renderDocumentPdf(template: DocumentTemplate, data: DocumentData): Buffer {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const tokens = resolveTokens(data);
  const toX = (pct: number) => (pct / 100) * PAGE_W_PT;
  const toY = (pct: number) => (pct / 100) * PAGE_H_PT;

  for (const element of template.elements) {
    const x = toX(element.x);
    const y = toY(element.y);
    const w = toX(element.w);
    const h = toY(element.h);
    const render = renderKind(element);

    if (render === 'logo' || render === 'image') {
      const src = (render === 'logo' ? data.logoData : element.imageData)?.trim();
      if (!src || !/^data:image\/(png|jpe?g|webp);base64,/i.test(src)) continue;
      try {
        const props = doc.getImageProperties(src);
        const ratio = props.width / props.height;
        let drawW = w;
        let drawH = w / ratio;
        if (drawH > h) {
          drawH = h;
          drawW = h * ratio;
        }
        const lower = src.toLowerCase();
        const fmt = lower.includes('image/png') ? 'PNG' : lower.includes('image/webp') ? 'WEBP' : 'JPEG';
        doc.addImage(src, fmt, x + (w - drawW) / 2, y + (h - drawH) / 2, drawW, drawH);
      } catch {
        // Skip unreadable image data.
      }
      continue;
    }

    if (render === 'line') {
      const [r, g, b] = hexToRgb(element.color, [242, 207, 29]);
      doc.setDrawColor(r, g, b);
      doc.setLineWidth(element.thickness ?? 1);
      doc.line(x, y + h / 2, x + w, y + h / 2);
      continue;
    }

    const fontSize = element.fontSize ?? 11;
    const family = element.font === 'sans' ? 'helvetica' : 'times';
    const [r, g, b] = hexToRgb(element.color, [17, 17, 17]);
    doc.setFont(family, fontStyle(element));
    doc.setFontSize(fontSize);
    doc.setTextColor(r, g, b);
    const lineHeight = fontSize * 1.25;

    if (render === 'table') {
      const labelW = Math.min(150, w * 0.3);
      const valueW = w - labelW;
      const padX = 10;
      const padY = 9;
      let rowY = y;
      doc.setDrawColor(180, 180, 180);
      doc.setLineWidth(0.75);
      for (const [label, value] of tableRows(element, tokens)) {
        const wrapped = doc.splitTextToSize(value || '-', valueW - padX * 2) as string[];
        const rowH = Math.max(fontSize * 2.6, wrapped.length * lineHeight + padY * 2 - fontSize * 0.25);
        doc.rect(x, rowY, labelW, rowH);
        doc.rect(x + labelW, rowY, valueW, rowH);
        doc.text(label, x + padX, rowY + padY + fontSize * 0.85);
        doc.text(wrapped, x + labelW + padX, rowY + padY + fontSize * 0.85, { lineHeightFactor: 1.25 });
        rowY += rowH;
      }
      continue;
    }

    const text = fillTokens(element.text ?? '', tokens);
    if (!text.trim()) continue;
    const lines = doc.splitTextToSize(text, w) as string[];
    const align = element.align ?? 'left';
    const anchorX = align === 'center' ? x + w / 2 : align === 'right' ? x + w : x;
    doc.text(lines, anchorX, y + fontSize * 0.85, { align, lineHeightFactor: 1.25 });
  }

  return Buffer.from(doc.output('arraybuffer'));
}

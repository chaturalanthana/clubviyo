import { useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent as ReactDragEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, ConfirmDialog, feedback } from '@cluberp/ui';
import { api, ApiClientError } from '../api.js';
import { useAuth } from '../auth.js';
import { DocumentShareModal, type ShareablePdfDocument } from '../components/document-share-modal.js';
import {
  DOCUMENT_KIND_LABEL,
  PAGE_W_PT,
  TABLE_ROWS,
  TEMPLATE_TOKENS,
  createElement,
  defaultTemplate,
  elementLabel,
  fillTokens,
  normalizeTokenSpacing,
  presetFor,
  presetsForDocument,
  renderDocumentPdf,
  renderKind,
  resolveTemplate,
  resolveTokens,
  tableRows,
  type CustomDocumentTemplate,
  type DocumentData,
  type DocumentKind,
  type DocumentTemplate,
  type SavedTemplates,
  type TemplateElement,
} from '../lib/document-templates.js';

type ClubSettings = {
  name?: string | null;
  legalName?: string | null;
  baseCurrency?: string | null;
  email?: string | null;
  mobile?: string | null;
  addressLine1?: string | null;
  city?: string | null;
  country?: string | null;
  logoData?: string | null;
};

type DragState = {
  id: string;
  mode: 'move' | 'resize';
  startX: number;
  startY: number;
  startClientX: number;
  startClientY: number;
  moved: boolean;
  origin: { x: number; y: number; w: number; h: number };
  groupOrigins?: Record<string, { x: number; y: number }>;
};

type MarqueeState = {
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
};

const KINDS: DocumentKind[] = ['letter'];
const MIN_ZOOM = 0.4;
const MAX_ZOOM = 3;
const FONT_SIZES = [6, 7, 8, 8.5, 9, 9.5, 10, 10.5, 11, 11.5, 12, 13, 13.5, 14, 15, 16, 18, 20, 22, 24, 28, 32, 36];
const TOKEN_LABELS = Object.fromEntries(TEMPLATE_TOKENS.map((t) => [t.token, t.label]));
let activeDraggedToken: string | null = null;

function escapeHtml(value: string) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function tokenChipHtml(token: string) {
  const label = TOKEN_LABELS[token] ?? token.replace(/^\{|\}$/g, '');
  return `<span contenteditable="false" draggable="true" data-token="${escapeHtml(token)}" class="cluberp-token-chip"><span>${escapeHtml(label)}</span><button type="button" data-remove-token="1" tabindex="-1" aria-label="Remove ${escapeHtml(label)}"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/></svg></button></span>`;
}

function tokensToHtml(text: string) {
  return escapeHtml(normalizeTokenSpacing(text))
    .replace(/\{(\w+)\}/g, (match) => tokenChipHtml(match))
    .replace(/\n/g, '<br>');
}

function appendTokenWithSpacing(text: string, token: string): string {
  const prefix = text && !/\s$/.test(text) ? ' ' : '';
  return normalizeTokenSpacing(`${text}${prefix}${token} `);
}

function ensureChipSpacing(root: HTMLElement) {
  root.querySelectorAll('[data-token]').forEach((chip) => {
    const prev = chip.previousSibling;
    if (prev?.nodeType === Node.TEXT_NODE) {
      const value = prev.nodeValue ?? '';
      if (value && !/\s$/.test(value)) prev.nodeValue = `${value} `;
    } else if (prev && prev.nodeType === Node.ELEMENT_NODE && (prev as HTMLElement).tagName !== 'BR') {
      chip.before(document.createTextNode(' '));
    }
    const next = chip.nextSibling;
    if (next?.nodeType === Node.TEXT_NODE) {
      const value = next.nodeValue ?? '';
      if (value && !/^\s/.test(value)) next.nodeValue = ` ${value}`;
    } else if (next && next.nodeType === Node.ELEMENT_NODE && (next as HTMLElement).tagName !== 'BR') {
      chip.after(document.createTextNode(' '));
    }
  });
}

function serializeNodes(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.nodeValue ?? '';
  if (node.nodeType !== Node.ELEMENT_NODE) return '';
  const el = node as HTMLElement;
  if (el.getAttribute('data-drop-placeholder')) return '';
  const token = el.getAttribute('data-token');
  if (token) return token;
  if (el.tagName === 'BR') return '\n';
  let out = '';
  el.childNodes.forEach((child, idx) => {
    const isBlock = child.nodeType === Node.ELEMENT_NODE && ((child as HTMLElement).tagName === 'DIV' || (child as HTMLElement).tagName === 'P');
    if (isBlock && idx > 0 && !out.endsWith('\n')) out += '\n';
    out += serializeNodes(child);
  });
  return out;
}

function createChipElement(token: string): HTMLSpanElement {
  const wrapper = document.createElement('span');
  wrapper.innerHTML = tokenChipHtml(token);
  return wrapper.firstElementChild as HTMLSpanElement;
}

function setChipDragImage(event: ReactDragEvent, source: HTMLElement) {
  const rect = source.getBoundingClientRect();
  const ghost = source.cloneNode(true) as HTMLElement;
  ghost.style.position = 'fixed';
  ghost.style.top = '-9999px';
  ghost.style.left = '-9999px';
  ghost.style.margin = '0';
  ghost.style.width = `${rect.width}px`;
  ghost.style.height = `${rect.height}px`;
  ghost.style.boxSizing = 'border-box';
  ghost.style.pointerEvents = 'none';
  ghost.style.opacity = '0.95';
  const computed = window.getComputedStyle(source);
  const scale = rect.height / (source.offsetHeight || rect.height || 1);
  if (Math.abs(scale - 1) > 0.02) {
    ghost.style.fontSize = `${parseFloat(computed.fontSize) * scale}px`;
  }
  document.body.appendChild(ghost);
  event.dataTransfer.setDragImage(ghost, rect.width / 2, rect.height + 14);
  window.requestAnimationFrame(() => ghost.remove());
}

function setCaretAtPoint(clientX: number, clientY: number): DOMRect | null {
  const sel = window.getSelection();
  if (!sel) return null;
  const docWithCaret = document as Document & {
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
  };
  let range: Range | null = null;
  if (typeof docWithCaret.caretRangeFromPoint === 'function') {
    range = docWithCaret.caretRangeFromPoint(clientX, clientY);
  } else if (typeof docWithCaret.caretPositionFromPoint === 'function') {
    const pos = docWithCaret.caretPositionFromPoint(clientX, clientY);
    if (pos) {
      range = document.createRange();
      range.setStart(pos.offsetNode, pos.offset);
      range.collapse(true);
    }
  }
  if (range) {
    sel.removeAllRanges();
    sel.addRange(range);
    const rects = range.getClientRects();
    const rect = rects[0] ?? range.getBoundingClientRect();
    if (rect && (rect.height > 0 || rect.left > 0 || rect.top > 0)) return rect;
  }
  return null;
}

function InlineTokenEditor({
  value,
  style,
  editorRef,
  onChange,
  onDone,
}: {
  value: string;
  style: CSSProperties;
  editorRef: RefObject<HTMLDivElement | null>;
  onChange: (next: string) => void;
  onDone: () => void;
}) {
  const draggedChipRef = useRef<HTMLElement | null>(null);
  const placeholderRef = useRef<HTMLSpanElement | null>(null);
  const lastValueRef = useRef<string | null>(null);

  const clearPlaceholder = () => {
    if (placeholderRef.current) {
      placeholderRef.current.remove();
      placeholderRef.current = null;
    }
  };

  useEffect(() => {
    const el = editorRef.current;
    if (!el || lastValueRef.current === value) return;
    el.innerHTML = tokensToHtml(value);
    lastValueRef.current = value;
  }, [value, editorRef]);

  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
  }, [editorRef]);

  const sync = () => {
    const el = editorRef.current;
    if (!el) return;
    const next = normalizeTokenSpacing(serializeNodes(el).replace(/\u00a0/g, ' '));
    lastValueRef.current = next;
    onChange(next);
  };

  return (
    <>
      <div
        ref={editorRef}
        contentEditable
        suppressContentEditableWarning
        className="h-full min-h-[1.5em] w-full bg-white/95 outline-none"
        style={{ ...style, caretColor: '#2563eb' }}
        onPointerDown={(event) => event.stopPropagation()}
        onInput={sync}
        onClick={(event) => {
          const target = event.target as HTMLElement | null;
          if (target?.getAttribute('data-remove-token')) {
            event.preventDefault();
            event.stopPropagation();
            target.closest('[data-token]')?.remove();
            sync();
          }
        }}
        onDragStart={(event) => {
          const chip = (event.target as HTMLElement | null)?.closest('[data-token]') as HTMLElement | null;
          if (!chip) return;
          const token = chip.getAttribute('data-token');
          if (!token) return;
          draggedChipRef.current = chip;
          activeDraggedToken = token;
          event.dataTransfer.setData('text/doc-token', token);
          event.dataTransfer.effectAllowed = 'move';
          setChipDragImage(event, chip);
        }}
        onDragEnd={() => {
          draggedChipRef.current = null;
          activeDraggedToken = null;
          clearPlaceholder();
        }}
        onDragLeave={(event) => {
          if (!editorRef.current?.contains(event.relatedTarget as Node | null)) {
            clearPlaceholder();
          }
        }}
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes('text/doc-token')) return;
          event.preventDefault();
          event.stopPropagation();
          event.dataTransfer.dropEffect = draggedChipRef.current ? 'move' : 'copy';
          const el = editorRef.current;
          if (!el) return;
          if (document.activeElement !== el) el.focus();
          const target = event.target as HTMLElement | null;
          if (placeholderRef.current && target && placeholderRef.current.contains(target)) return;

          setCaretAtPoint(event.clientX, event.clientY);
          const sel = window.getSelection();
          if (!sel || sel.rangeCount === 0 || !el.contains(sel.anchorNode)) return;
          const range = sel.getRangeAt(0);
          if (placeholderRef.current && placeholderRef.current.contains(range.startContainer)) return;

          if (!placeholderRef.current) {
            const caret = document.createElement('span');
            caret.contentEditable = 'false';
            caret.setAttribute('data-drop-placeholder', '1');
            caret.setAttribute('aria-hidden', 'true');
            caret.className = 'cluberp-drop-caret';
            placeholderRef.current = caret;
          }
          range.insertNode(placeholderRef.current);
          range.setStartAfter(placeholderRef.current);
          range.collapse(true);
          sel.removeAllRanges();
          sel.addRange(range);
        }}
        onDrop={(event) => {
          const token = event.dataTransfer.getData('text/doc-token') || activeDraggedToken;
          activeDraggedToken = null;
          if (!token) {
            clearPlaceholder();
            return;
          }
          event.preventDefault();
          event.stopPropagation();
          const el = editorRef.current;
          if (!el) return;
          const chip = createChipElement(token);
          if (placeholderRef.current && el.contains(placeholderRef.current)) {
            placeholderRef.current.replaceWith(chip);
            placeholderRef.current = null;
          } else {
            setCaretAtPoint(event.clientX, event.clientY);
            const sel = window.getSelection();
            if (sel && sel.rangeCount > 0 && el.contains(sel.anchorNode)) {
              const range = sel.getRangeAt(0);
              range.deleteContents();
              range.insertNode(chip);
            } else {
              el.appendChild(chip);
            }
          }
          if (draggedChipRef.current && el.contains(draggedChipRef.current)) {
            draggedChipRef.current.remove();
            draggedChipRef.current = null;
          }
          ensureChipSpacing(el);
          sync();
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            clearPlaceholder();
            onDone();
          }
        }}
        onBlur={(event) => {
          clearPlaceholder();
          const next = event.relatedTarget as HTMLElement | null;
          if (next?.getAttribute('data-token-palette')) return;
          onDone();
        }}
      />
    </>
  );
}

const round = (value: number) => Math.round(value * 10) / 10;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function sampleData(kind: DocumentKind, club: ClubSettings | undefined): DocumentData {
  const today = new Date().toISOString().slice(0, 10);
  const isVoucher = kind === 'voucher';
  return {
    clubName: club?.legalName?.trim() || club?.name?.trim() || 'Your Club',
    clubAddress: [club?.addressLine1, club?.city, club?.country].map((s) => s?.trim()).filter(Boolean).join(', '),
    clubPhone: club?.mobile?.trim() ?? '',
    clubEmail: club?.email?.trim() ?? '',
    logoData: club?.logoData ?? null,
    currency: (club?.baseCurrency ?? 'LKR').trim() || 'LKR',
    number: isVoucher ? 'EXP-0001' : 'RCP-0001',
    date: today,
    partyLabel: isVoucher ? 'Payee' : 'Name',
    partyName: isVoucher ? 'ABC Sports Supplies' : 'Elevenites - Batch of 2011',
    amount: '220000.00',
    method: 'Cash',
    purpose: isVoucher ? 'Equipment' : 'Financial Donation',
    notes: '',
  };
}

function ptStyle(pt: number): string {
  return `calc(${pt} * 100cqw / ${PAGE_W_PT})`;
}

function textStyle(element: TemplateElement): CSSProperties {
  return {
    fontSize: ptStyle(element.fontSize ?? 11),
    fontWeight: element.bold ? 700 : 400,
    fontStyle: element.italic ? 'italic' : 'normal',
    fontFamily: element.font === 'sans' ? 'Helvetica, Arial, sans-serif' : '"Times New Roman", Times, serif',
    color: element.color ?? '#111111',
    textAlign: element.align ?? 'left',
    lineHeight: 1.25,
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
  };
}

function ElementPreview({
  element,
  tokens,
  logoData,
}: {
  element: TemplateElement;
  tokens: Record<string, string>;
  logoData: string | null;
}) {
  const render = renderKind(element);
  if (render === 'logo') {
    return logoData ? (
      <img src={logoData} alt="" className="pointer-events-none h-full w-full object-contain" draggable={false} />
    ) : (
      <div className="flex h-full w-full items-center justify-center rounded border border-dashed border-slate-300 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
        Logo
      </div>
    );
  }
  if (render === 'image') {
    return element.imageData ? (
      <img src={element.imageData} alt={element.imageName ?? ''} className="pointer-events-none h-full w-full object-contain" draggable={false} />
    ) : (
      <div className="flex h-full w-full items-center justify-center rounded border border-dashed border-slate-300 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
        Image
      </div>
    );
  }
  if (render === 'line') {
    return (
      <div className="flex h-full w-full items-center">
        <div
          className="w-full"
          style={{ height: ptStyle(element.thickness ?? 1), background: element.color ?? '#F2CF1D' }}
        />
      </div>
    );
  }
  if (render === 'table') {
    return (
      <table className="w-full border-collapse" style={textStyle(element)}>
        <tbody>
          {tableRows(element, tokens).map(([label, value]) => (
            <tr key={label}>
              <td
                className="border border-[#b4b4b4] align-top"
                style={{ width: '30%', padding: `${ptStyle(9)} ${ptStyle(10)}` }}
              >
                {label}
              </td>
              <td className="border border-[#b4b4b4] align-top" style={{ padding: `${ptStyle(9)} ${ptStyle(10)}` }}>
                {value || '-'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  }
  return <div style={textStyle(element)}>{fillTokens(element.text ?? '', tokens)}</div>;
}

function Stepper({
  value,
  options,
  onChange,
  disabled,
  format = (v) => String(v),
}: {
  value: number;
  options: number[];
  onChange: (next: number) => void;
  disabled?: boolean;
  format?: (v: number) => string;
}) {
  const list = options.includes(value) ? options : [...options, value].sort((a, b) => a - b);
  const index = list.indexOf(value);
  return (
    <div className="inline-flex h-8 items-center rounded-full border border-[var(--color-line)] bg-white">
      <button
        type="button"
        disabled={disabled || index <= 0}
        className="h-full w-7 rounded-l-full text-base text-[var(--color-muted)] hover:bg-[var(--color-bg)] hover:text-[var(--color-ink)] disabled:opacity-30"
        onClick={() => onChange(list[index - 1] ?? value)}
      >
        −
      </button>
      <span className="min-w-[38px] text-center text-xs font-semibold text-[var(--color-ink)]">{format(value)}</span>
      <button
        type="button"
        disabled={disabled || index >= list.length - 1}
        className="h-full w-7 rounded-r-full text-base text-[var(--color-muted)] hover:bg-[var(--color-bg)] hover:text-[var(--color-ink)] disabled:opacity-30"
        onClick={() => onChange(list[index + 1] ?? value)}
      >
        +
      </button>
    </div>
  );
}

function ToggleChip({
  active,
  onClick,
  disabled,
  children,
  title,
}: {
  active: boolean;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
  title?: string;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex h-8 w-8 items-center justify-center rounded-full border text-xs font-semibold transition-colors disabled:opacity-40 ${
        active
          ? 'border-[var(--color-ink)] bg-[var(--color-ink)] text-white'
          : 'border-[var(--color-line)] bg-white text-[var(--color-muted)] hover:text-[var(--color-ink)]'
      }`}
    >
      {children}
    </button>
  );
}

function AlignIcon({ align }: { align: 'left' | 'center' | 'right' }) {
  const lines =
    align === 'left'
      ? ['M4 6h16', 'M4 10h10', 'M4 14h16', 'M4 18h10']
      : align === 'center'
        ? ['M4 6h16', 'M7 10h10', 'M4 14h16', 'M7 18h10']
        : ['M4 6h16', 'M10 10h10', 'M4 14h16', 'M10 18h10'];
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="h-4 w-4" aria-hidden>
      {lines.map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

function FieldLabel({ children }: { children: ReactNode }) {
  return <span className="text-xs font-semibold uppercase tracking-wide text-[var(--color-muted)]">{children}</span>;
}

export function DocumentDesignerPage() {
  const auth = useAuth();
  const queryClient = useQueryClient();
  const canEdit = auth.can('config.administer');
  const kind: DocumentKind = 'letter';
  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<CustomDocumentTemplate | null>(null);
  const [creatingDoc, setCreatingDoc] = useState(false);
  const [newDocName, setNewDocName] = useState('');
  const [drafts, setDrafts] = useState<Record<string, DocumentTemplate>>({});
  const [dirty, setDirty] = useState<Record<string, boolean>>({});
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const selectedId = selectedIds.length === 1 ? selectedIds[0]! : null;
  const setSelectedId = (id: string | null) => setSelectedIds(id ? [id] : []);
  const [marquee, setMarquee] = useState<MarqueeState | null>(null);
  const marqueeRef = useRef<MarqueeState | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [activeDock, setActiveDock] = useState<'layers' | 'fields' | 'add' | 'table' | null>('layers');
  const [preview, setPreview] = useState<ShareablePdfDocument | null>(null);
  const [view, setView] = useState({ zoom: 1, x: 0, y: 0 });
  const [panning, setPanning] = useState(false);
  const [spacePan, setSpacePan] = useState(false);
  const spacePanRef = useRef(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const didDragRef = useRef(false);
  const panRef = useRef<{ startX: number; startY: number; originX: number; originY: number } | null>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  const inlineEditorRef = useRef<HTMLDivElement>(null);
  const historyRef = useRef<Record<string, { past: DocumentTemplate[]; future: DocumentTemplate[] }>>({});
  const dragSnapshotPushedRef = useRef(false);

  const saved = useQuery({
    queryKey: ['document-templates'],
    queryFn: () => api<SavedTemplates>('/v1/settings/document-templates'),
  });
  const club = useQuery({
    queryKey: ['club-settings'],
    queryFn: () => api<ClubSettings>('/v1/settings/club'),
    staleTime: 60_000,
  });

  const customDocs = saved.data?.custom ?? [];
  const activeDoc: CustomDocumentTemplate | null =
    customDocs.find((item) => item.id === activeDocId) ?? customDocs[0] ?? null;

  useEffect(() => {
    if (!activeDocId && customDocs.length > 0) {
      setActiveDocId(customDocs[0]!.id);
    } else if (activeDocId && !customDocs.some((item) => item.id === activeDocId)) {
      setActiveDocId(customDocs[0]?.id ?? null);
    }
  }, [activeDocId, customDocs]);

  const template: DocumentTemplate = activeDoc
    ? (drafts[activeDoc.id] ?? activeDoc.template)
    : { version: 1, elements: [] };
  const data = useMemo(() => sampleData(kind, club.data), [kind, club.data]);
  const tokens = useMemo(() => resolveTokens(data), [data]);
  const selected = template.elements.find((item) => item.id === selectedId) ?? null;

  const placedKinds = new Set(template.elements.map((item) => item.kind));
  const available = presetsForDocument(kind).filter((presetKind) => presetFor(presetKind).multiple || !placedKinds.has(presetKind));

  const pushHistory = (docId: string, snapshot: DocumentTemplate) => {
    const entry = historyRef.current[docId] ?? { past: [], future: [] };
    historyRef.current[docId] = {
      past: [...entry.past.slice(-49), snapshot],
      future: [],
    };
  };

  const commit = (next: DocumentTemplate) => {
    if (!activeDoc) return;
    pushHistory(activeDoc.id, template);
    setDrafts((current) => ({ ...current, [activeDoc.id]: next }));
    setDirty((current) => ({ ...current, [activeDoc.id]: true }));
  };

  const undo = () => {
    if (!activeDoc || !canEdit) return;
    const entry = historyRef.current[activeDoc.id];
    if (!entry || entry.past.length === 0) return;
    const previous = entry.past[entry.past.length - 1]!;
    historyRef.current[activeDoc.id] = {
      past: entry.past.slice(0, -1),
      future: [...entry.future.slice(-49), template],
    };
    setDrafts((current) => ({ ...current, [activeDoc.id]: previous }));
    setDirty((current) => ({ ...current, [activeDoc.id]: true }));
    setSelectedIds((cur) => cur.filter((id) => previous.elements.some((el) => el.id === id)));
  };

  const redo = () => {
    if (!activeDoc || !canEdit) return;
    const entry = historyRef.current[activeDoc.id];
    if (!entry || entry.future.length === 0) return;
    const next = entry.future[entry.future.length - 1]!;
    historyRef.current[activeDoc.id] = {
      past: [...entry.past.slice(-49), template],
      future: entry.future.slice(0, -1),
    };
    setDrafts((current) => ({ ...current, [activeDoc.id]: next }));
    setDirty((current) => ({ ...current, [activeDoc.id]: true }));
    setSelectedIds((cur) => cur.filter((id) => next.elements.some((el) => el.id === id)));
  };

  const updateElement = (id: string, patch: Partial<TemplateElement>) => {
    commit({
      ...template,
      elements: template.elements.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    });
  };

  const removeElement = (id: string) => {
    commit({ ...template, elements: template.elements.filter((item) => item.id !== id) });
    if (selectedId === id) setSelectedId(null);
  };

  const addElement = (presetKind: string, position?: { x: number; y: number }) => {
    const element = createElement(presetKind, position);
    if (template.elements.some((item) => item.id === element.id)) return;
    commit({ ...template, elements: [...template.elements, element] });
    setSelectedId(element.id);
  };

  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const uploadTargetIdRef = useRef<string | null>(null);

  const openImagePicker = (targetElementId?: string) => {
    if (!canEdit) return;
    uploadTargetIdRef.current = targetElementId ?? null;
    if (imageInputRef.current) {
      imageInputRef.current.value = '';
      imageInputRef.current.click();
    }
  };

  const handleImageFileChange = (file: File | undefined) => {
    if (!file || !canEdit) return;
    if (!/^image\/(png|jpeg|webp)$/i.test(file.type)) {
      feedback.error('Please upload a PNG, JPG, or WebP image.');
      return;
    }
    if (file.size > 800 * 1024) {
      feedback.error('Image must be under 800 KB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      const targetId = uploadTargetIdRef.current;
      uploadTargetIdRef.current = null;
      if (targetId && template.elements.some((item) => item.id === targetId)) {
        updateElement(targetId, { imageData: dataUrl, imageName: file.name });
        return;
      }
      const element: TemplateElement = {
        ...createElement('image'),
        imageData: dataUrl,
        imageName: file.name,
      };
      commit({ ...template, elements: [...template.elements, element] });
      setSelectedId(element.id);
    };
    reader.readAsDataURL(file);
  };

  const pointToPercent = (clientX: number, clientY: number) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: ((clientX - rect.left) / rect.width) * 100,
      y: ((clientY - rect.top) / rect.height) * 100,
    };
  };

  const startDrag = (event: ReactPointerEvent, element: TemplateElement, mode: DragState['mode']) => {
    if (!canEdit || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.shiftKey && mode === 'move') {
      setSelectedIds((cur) => (cur.includes(element.id) ? cur.filter((id) => id !== element.id) : [...cur, element.id]));
      return;
    }
    const isInGroup = mode === 'move' && selectedIds.length > 1 && selectedIds.includes(element.id);
    if (!isInGroup) {
      setSelectedId(element.id);
    }
    const groupOrigins = isInGroup
      ? Object.fromEntries(
          template.elements
            .filter((item) => selectedIds.includes(item.id))
            .map((item) => [item.id, { x: item.x, y: item.y }]),
        )
      : undefined;
    const point = pointToPercent(event.clientX, event.clientY);
    dragRef.current = {
      id: element.id,
      mode,
      startX: point.x,
      startY: point.y,
      startClientX: event.clientX,
      startClientY: event.clientY,
      moved: false,
      origin: { x: element.x, y: element.y, w: element.w, h: element.h },
      groupOrigins,
    };
    didDragRef.current = false;
    dragSnapshotPushedRef.current = false;
  };

  const liveRef = useRef({ template, docId: activeDoc?.id ?? null });
  liveRef.current = { template, docId: activeDoc?.id ?? null };

  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      const pan = panRef.current;
      if (pan) {
        setView((cur) => ({
          ...cur,
          x: pan.originX + (event.clientX - pan.startX),
          y: pan.originY + (event.clientY - pan.startY),
        }));
        return;
      }
      const mq = marqueeRef.current;
      if (mq) {
        const point = pointToPercent(event.clientX, event.clientY);
        const nextMq: MarqueeState = {
          ...mq,
          currentX: clamp(point.x, 0, 100),
          currentY: clamp(point.y, 0, 100),
        };
        marqueeRef.current = nextMq;
        setMarquee(nextMq);
        const minX = Math.min(nextMq.startX, nextMq.currentX);
        const maxX = Math.max(nextMq.startX, nextMq.currentX);
        const minY = Math.min(nextMq.startY, nextMq.currentY);
        const maxY = Math.max(nextMq.startY, nextMq.currentY);
        if (maxX - minX > 0.5 || maxY - minY > 0.5) {
          const hits = liveRef.current.template.elements
            .filter((el) => el.x + el.w >= minX && el.x <= maxX && el.y + el.h >= minY && el.y <= maxY)
            .map((el) => el.id);
          setSelectedIds(hits);
        }
        return;
      }
      const drag = dragRef.current;
      if (!drag) return;
      if (!drag.moved) {
        if (Math.hypot(event.clientX - drag.startClientX, event.clientY - drag.startClientY) < 4) return;
        drag.moved = true;
        didDragRef.current = true;
      }
      const point = pointToPercent(event.clientX, event.clientY);
      const dx = point.x - drag.startX;
      const dy = point.y - drag.startY;
      const { template: current, docId } = liveRef.current;
      if (!docId) return;
      if (!dragSnapshotPushedRef.current) {
        pushHistory(docId, current);
        dragSnapshotPushedRef.current = true;
      }
      if (drag.mode === 'move' && drag.groupOrigins) {
        const origins = drag.groupOrigins;
        setDrafts((all) => ({
          ...all,
          [docId]: {
            ...current,
            elements: current.elements.map((item) => {
              const orig = origins[item.id];
              if (!orig) return item;
              return {
                ...item,
                x: round(clamp(orig.x + dx, -5, 100 - Math.min(item.w, 5))),
                y: round(clamp(orig.y + dy, -5, 100 - Math.min(item.h, 2))),
              };
            }),
          },
        }));
        setDirty((all) => ({ ...all, [docId]: true }));
        return;
      }
      const patch =
        drag.mode === 'move'
          ? {
              x: round(clamp(drag.origin.x + dx, -5, 100 - Math.min(drag.origin.w, 5))),
              y: round(clamp(drag.origin.y + dy, -5, 100 - Math.min(drag.origin.h, 2))),
            }
          : {
              w: round(clamp(drag.origin.w + dx, 2, 105 - drag.origin.x)),
              h: round(clamp(drag.origin.h + dy, 0.4, 105 - drag.origin.y)),
            };
      setDrafts((all) => ({
        ...all,
        [docId]: {
          ...current,
          elements: current.elements.map((item) => (item.id === drag.id ? { ...item, ...patch } : item)),
        },
      }));
      setDirty((all) => ({ ...all, [docId]: true }));
    };
    const onUp = () => {
      dragRef.current = null;
      if (marqueeRef.current) {
        marqueeRef.current = null;
        setMarquee(null);
      }
      if (panRef.current) {
        panRef.current = null;
        setPanning(false);
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, []);

  useEffect(() => {
    const isEditable = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      return Boolean(
        el &&
          (el.tagName === 'INPUT' ||
            el.tagName === 'TEXTAREA' ||
            el.tagName === 'SELECT' ||
            el.isContentEditable),
      );
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== 'Space' || isEditable(event.target)) return;
      event.preventDefault();
      if (!spacePanRef.current) {
        spacePanRef.current = true;
        setSpacePan(true);
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code !== 'Space') return;
      spacePanRef.current = false;
      setSpacePan(false);
    };
    const onBlur = () => {
      spacePanRef.current = false;
      setSpacePan(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = stage.getBoundingClientRect();
      const cur = viewRef.current;
      const factor = Math.exp(-event.deltaY * 0.002);
      const nextZoom = clamp(cur.zoom * factor, MIN_ZOOM, MAX_ZOOM);
      const ratio = nextZoom / cur.zoom;
      const cx = event.clientX - (rect.left + rect.width / 2);
      const cy = event.clientY - (rect.top + rect.height / 2);
      setView({
        zoom: nextZoom,
        x: cx - (cx - cur.x) * ratio,
        y: cy - (cy - cur.y) * ratio,
      });
    };
    stage.addEventListener('wheel', onWheel, { passive: false });
    return () => stage.removeEventListener('wheel', onWheel);
  }, [activeDoc?.id]);

  const zoomBy = (factor: number) => {
    setView((cur) => ({ ...cur, zoom: clamp(cur.zoom * factor, MIN_ZOOM, MAX_ZOOM) }));
  };

  const resetView = () => setView({ zoom: 1, x: 0, y: 0 });

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!selected || !canEdit) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault();
        removeElement(selected.id);
        return;
      }
      const step = event.shiftKey ? 2 : 0.5;
      const moves: Record<string, [number, number]> = {
        ArrowLeft: [-step, 0],
        ArrowRight: [step, 0],
        ArrowUp: [0, -step],
        ArrowDown: [0, step],
      };
      const move = moves[event.key];
      if (!move) return;
      event.preventDefault();
      updateElement(selected.id, { x: round(selected.x + move[0]), y: round(selected.y + move[1]) });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  useEffect(() => {
    setSelectedId(null);
    setEditingId(null);
  }, [activeDoc?.id]);

  useEffect(() => {
    if (editingId && editingId !== selectedId) {
      setEditingId(null);
    }
  }, [editingId, selectedId]);

  useEffect(() => {
    return () => {
      if (preview) URL.revokeObjectURL(preview.blobUrl);
    };
  }, [preview]);

  const save = useMutation({
    mutationFn: (input: CustomDocumentTemplate) =>
      api<SavedTemplates>('/v1/settings/document-templates/custom', {
        method: 'PUT',
        body: JSON.stringify(input),
      }),
    onSuccess: (result, input) => {
      queryClient.setQueryData(['document-templates'], result);
      setDrafts((current) => {
        const next = { ...current };
        delete next[input.id];
        return next;
      });
      setDirty((current) => ({ ...current, [input.id]: false }));
      setActiveDocId(input.id);
      setCreatingDoc(false);
      setNewDocName('');
      feedback.success(`${input.name} saved.`);
    },
    onError: (error) => {
      if (error instanceof ApiClientError) feedback.fromApi(error.body);
      else feedback.error('Could not save the document.');
    },
  });

  const removeDoc = useMutation({
    mutationFn: (id: string) =>
      api<SavedTemplates>(`/v1/settings/document-templates/custom/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      }),
    onSuccess: (result, id) => {
      queryClient.setQueryData(['document-templates'], result);
      setDrafts((current) => {
        const next = { ...current };
        delete next[id];
        return next;
      });
      setDirty((current) => {
        const next = { ...current };
        delete next[id];
        return next;
      });
      setPendingDelete(null);
      feedback.success('Document removed.');
    },
    onError: (error) => {
      if (error instanceof ApiClientError) feedback.fromApi(error.body);
      else feedback.error('Could not remove the document.');
    },
  });

  const createNewDocument = () => {
    const trimmed = newDocName.trim();
    if (!trimmed || !canEdit) return;
    const id = `doc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    save.mutate({ id, name: trimmed, template: { version: 1, elements: [] } });
  };

  const openPreview = () => {
    if (!activeDoc) return;
    const blob = renderDocumentPdf(template, data);
    const slug = activeDoc.name.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'document';
    setPreview({
      title: `${activeDoc.name} preview`,
      filename: `${slug}-preview.pdf`,
      blob,
      blobUrl: URL.createObjectURL(blob),
    });
  };

  const resetLayout = () => {
    commit({ version: 1, elements: [] });
    setSelectedId(null);
  };

  const insertToken = (token: string) => {
    if (!selected) return;
    const editor = editingId === selected.id ? inlineEditorRef.current : null;
    if (editor) {
      editor.focus();
      const sel = window.getSelection();
      const chip = createChipElement(token);
      if (sel && sel.rangeCount > 0 && editor.contains(sel.anchorNode)) {
        const range = sel.getRangeAt(0);
        range.deleteContents();
        range.insertNode(chip);
      } else {
        editor.appendChild(chip);
      }
      ensureChipSpacing(editor);
      const after = chip.nextSibling;
      const nextRange = document.createRange();
      if (after && after.nodeType === Node.TEXT_NODE) {
        nextRange.setStart(after, Math.min(1, (after.nodeValue ?? '').length));
      } else {
        nextRange.setStartAfter(chip);
      }
      nextRange.collapse(true);
      sel?.removeAllRanges();
      sel?.addRange(nextRange);
      editor.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    const current = selected.text ?? '';
    updateElement(selected.id, { text: appendTokenWithSpacing(current, token) });
  };

  const selectedRender = selected ? renderKind(selected) : null;

  useEffect(() => {
    if (selected && selectedRender === 'table') {
      setActiveDock('table');
    } else if (canEdit && selected && selectedRender === 'text') {
      setActiveDock('fields');
    } else if (activeDock === 'table' || activeDock === 'fields') {
      setActiveDock(null);
    }
  }, [canEdit, selected?.id, selectedRender]);

  useEffect(() => {
    if (!canEdit || !activeDoc) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        setEditingId(null);
        if (event.shiftKey) redo();
        else undo();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') {
        event.preventDefault();
        setEditingId(null);
        redo();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
        event.preventDefault();
        setEditingId(null);
        setSelectedIds(template.elements.map((item) => item.id));
        return;
      }
      if (selectedIds.length === 0) return;
      if (
        event.key !== 'ArrowUp' &&
        event.key !== 'ArrowDown' &&
        event.key !== 'ArrowLeft' &&
        event.key !== 'ArrowRight'
      ) {
        return;
      }
      event.preventDefault();
      const step = event.shiftKey ? 2 : 0.5;
      const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
      const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0;
      commit({
        ...template,
        elements: template.elements.map((item) =>
          selectedIds.includes(item.id)
            ? { ...item, x: round(clamp(item.x + dx, 0, 98)), y: round(clamp(item.y + dy, 0, 98)) }
            : item,
        ),
      });
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeDoc, canEdit, selectedIds, template]);

  return (
    <div className="cluberp-full-bleed flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-white">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[var(--color-line)] bg-[#fafafa] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          {customDocs.length > 0 ? (
            <div className="inline-flex flex-wrap items-center gap-1 rounded-full border border-[var(--color-line)] bg-white p-1">
              {customDocs.map((doc) => {
                const isActive = activeDoc?.id === doc.id;
                return (
                  <div
                    key={doc.id}
                    className={`inline-flex items-center rounded-full transition-colors ${
                      isActive ? 'bg-[var(--color-ink)] text-white' : 'text-[var(--color-muted)] hover:text-[var(--color-ink)]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setActiveDocId(doc.id)}
                      className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-semibold"
                    >
                      {doc.name}
                      {dirty[doc.id] ? <span className="h-1.5 w-1.5 rounded-full bg-[var(--color-brand)]" aria-label="Unsaved" /> : null}
                    </button>
                    {canEdit && isActive ? (
                      <button
                        type="button"
                        title={`Delete ${doc.name}`}
                        aria-label={`Delete ${doc.name}`}
                        disabled={removeDoc.isPending}
                        onClick={() => setPendingDelete(doc)}
                        className="mr-1.5 inline-flex h-5 w-5 items-center justify-center rounded-full text-xs text-white/75 hover:bg-white/20 hover:text-white"
                      >
                        ×
                      </button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : null}
          {canEdit ? (
            creatingDoc ? (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  createNewDocument();
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-line)] bg-white p-1 pl-3"
              >
                <input
                  type="text"
                  autoFocus
                  value={newDocName}
                  onChange={(event) => setNewDocName(event.target.value)}
                  placeholder="Document name (e.g. Thanking letter)"
                  className="w-56 bg-transparent text-sm text-[var(--color-ink)] outline-none placeholder:text-slate-400"
                />
                <button
                  type="submit"
                  disabled={!newDocName.trim() || save.isPending}
                  className="rounded-full bg-[var(--color-ink)] px-3 py-1 text-xs font-semibold text-white disabled:opacity-40"
                >
                  Create
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCreatingDoc(false);
                    setNewDocName('');
                  }}
                  className="rounded-full px-2 py-1 text-xs font-semibold text-[var(--color-muted)] hover:text-[var(--color-ink)]"
                >
                  Cancel
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => setCreatingDoc(true)}
                className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-slate-300 bg-white px-3.5 py-1.5 text-sm font-semibold text-[var(--color-ink)] hover:border-[var(--color-ink)]"
              >
                <span>+</span>
                New document
              </button>
            )
          ) : null}
        </div>
        <div className="flex items-center gap-3">
          {activeDoc ? (
            <>
              <div className="inline-flex h-9 items-center rounded-full border border-[var(--color-line)] bg-white px-1" role="group" aria-label="Artboard zoom">
                <button
                  type="button"
                  disabled={view.zoom <= MIN_ZOOM}
                  aria-label="Zoom out"
                  onClick={() => zoomBy(1 / 1.15)}
                  className="flex h-7 w-7 items-center justify-center rounded-full text-base text-[var(--color-muted)] hover:bg-[var(--color-bg)] hover:text-[var(--color-ink)] disabled:opacity-30"
                >
                  −
                </button>
                <button
                  type="button"
                  title="Reset view"
                  onClick={resetView}
                  className="min-w-[46px] px-1.5 text-center text-xs font-semibold text-[var(--color-ink)] hover:text-[var(--color-brand)]"
                >
                  {Math.round(view.zoom * 100)}%
                </button>
                <button
                  type="button"
                  disabled={view.zoom >= MAX_ZOOM}
                  aria-label="Zoom in"
                  onClick={() => zoomBy(1.15)}
                  className="flex h-7 w-7 items-center justify-center rounded-full text-base text-[var(--color-muted)] hover:bg-[var(--color-bg)] hover:text-[var(--color-ink)] disabled:opacity-30"
                >
                  +
                </button>
              </div>
              <button
                type="button"
                disabled={!canEdit}
                onClick={resetLayout}
                className="text-sm font-semibold text-[var(--color-muted)] hover:text-[var(--color-ink)] disabled:opacity-40"
              >
                Reset layout
              </button>
              <Button type="button" variant="secondary" onClick={openPreview}>
                Preview
              </Button>
              {canEdit ? (
                <Button
                  type="button"
                  disabled={save.isPending || !dirty[activeDoc.id]}
                  onClick={() => save.mutate({ id: activeDoc.id, name: activeDoc.name, template })}
                >
                  {save.isPending ? 'Saving…' : 'Save'}
                </Button>
              ) : null}
            </>
          ) : null}
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {!activeDoc ? (
          <div
            className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center"
            style={{ background: 'radial-gradient(circle at 1px 1px, #e4e4e4 1px, transparent 0) 0 0 / 16px 16px, #f4f5f7' }}
          >
            <div className="flex max-w-md flex-col items-center gap-3 rounded-2xl border border-[var(--color-line)] bg-white p-7 shadow-sm">
              <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-[var(--color-bg)] text-[var(--color-muted)]">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6" aria-hidden>
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
                  <polyline points="14 2 14 8 20 8" />
                  <path d="M12 18v-6" />
                  <path d="M9 15h6" />
                </svg>
              </span>
              <p className="text-sm text-[var(--color-muted)]">Create your first document.</p>
              {canEdit ? (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    createNewDocument();
                  }}
                  className="mt-1 flex w-full items-center gap-2"
                >
                  <input
                    type="text"
                    value={newDocName}
                    onChange={(event) => setNewDocName(event.target.value)}
                    placeholder="Document name (e.g. Thanking letter)"
                    className="h-10 min-w-0 flex-1 rounded-lg border border-[var(--color-line)] bg-white px-3 text-sm text-[var(--color-ink)] outline-none focus:border-[var(--color-ink)]"
                  />
                  <Button type="submit" disabled={!newDocName.trim() || save.isPending}>
                    {save.isPending ? 'Creating…' : 'Create'}
                  </Button>
                </form>
              ) : null}
            </div>
          </div>
        ) : (
        <div
          ref={stageRef}
          className={`relative flex min-w-0 flex-1 select-none items-center justify-center overflow-hidden p-6 ${panning ? 'cursor-grabbing' : spacePan ? 'cursor-grab' : 'cursor-grab'}`}
          style={{
            background: 'radial-gradient(circle at 1px 1px, #e4e4e4 1px, transparent 0) 0 0 / 16px 16px, #f4f5f7',
          }}
          onPointerDownCapture={(event) => {
            if (!spacePanRef.current || event.button !== 0) return;
            const target = event.target as HTMLElement | null;
            if (target?.closest('[data-artboard-ui="1"]')) return;
            event.preventDefault();
            event.stopPropagation();
            panRef.current = {
              startX: event.clientX,
              startY: event.clientY,
              originX: viewRef.current.x,
              originY: viewRef.current.y,
            };
            setPanning(true);
          }}
          onPointerDown={(event) => {
            if (event.button !== 0 && event.button !== 1) return;
            const target = event.target as HTMLElement | null;
            if (target?.closest('[data-artboard-ui="1"]')) return;
            if (event.button === 0 && target?.closest('[data-artboard-el="1"]')) return;
            event.preventDefault();
            if (event.button === 0) {
              setSelectedId(null);
              setEditingId(null);
            }
            panRef.current = {
              startX: event.clientX,
              startY: event.clientY,
              originX: viewRef.current.x,
              originY: viewRef.current.y,
            };
            setPanning(true);
          }}
          onDoubleClick={(event) => {
            const target = event.target as HTMLElement | null;
            if (target?.closest('[data-artboard-el="1"], [data-artboard-ui="1"]')) return;
            resetView();
          }}
        >
          <input
            ref={imageInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(event) => handleImageFileChange(event.target.files?.[0])}
          />
          <div
            data-artboard-ui="1"
            className="absolute left-3 top-3 z-20 flex flex-col gap-2"
          >
            <button
              type="button"
              title="On page"
              aria-label="On page"
              aria-pressed={activeDock === 'layers'}
              onClick={() => setActiveDock((current) => (current === 'layers' ? null : 'layers'))}
              className={`inline-flex h-11 w-11 items-center justify-center rounded-lg border shadow-sm transition-colors ${
                activeDock === 'layers'
                  ? 'border-[var(--color-ink)] bg-[var(--color-ink)] text-white'
                  : 'border-[var(--color-line)] bg-white text-[var(--color-muted)] hover:text-[var(--color-ink)]'
              }`}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden>
                <polygon points="12 2 2 7 12 12 22 7 12 2" />
                <polyline points="2 12 12 17 22 12" />
                <polyline points="2 17 12 22 22 17" />
              </svg>
            </button>
            {canEdit && selected && selectedRender === 'text' ? (
              <button
                type="button"
                title="Insert field"
                aria-label="Insert field"
                aria-pressed={activeDock === 'fields'}
                onClick={() => setActiveDock((current) => (current === 'fields' ? null : 'fields'))}
                className={`inline-flex h-11 w-11 items-center justify-center rounded-lg border shadow-sm transition-colors ${
                  activeDock === 'fields'
                    ? 'border-[var(--color-ink)] bg-[var(--color-ink)] text-white'
                    : 'border-[var(--color-line)] bg-white text-[var(--color-muted)] hover:text-[var(--color-ink)]'
                }`}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden>
                  <path d="M8 3H7a2 2 0 0 0-2 2v5a2 2 0 0 1-2 2 2 2 0 0 1 2 2v5c0 1.1.9 2 2 2h1" />
                  <path d="M16 21h1a2 2 0 0 0 2-2v-5c0-1.1.9-2 2-2a2 2 0 0 1-2-2V5a2 2 0 0 0-2-2h-1" />
                </svg>
              </button>
            ) : null}
            {canEdit ? (
              <button
                type="button"
                title="Add element"
                aria-label="Add element"
                aria-pressed={activeDock === 'add'}
                onClick={() => setActiveDock((current) => (current === 'add' ? null : 'add'))}
                className={`inline-flex h-11 w-11 items-center justify-center rounded-lg border shadow-sm transition-colors ${
                  activeDock === 'add'
                    ? 'border-[var(--color-ink)] bg-[var(--color-ink)] text-white'
                    : 'border-[var(--color-line)] bg-white text-[var(--color-muted)] hover:text-[var(--color-ink)]'
                }`}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden>
                  <rect x="3" y="3" width="18" height="18" rx="3" />
                  <path d="M12 8v8" />
                  <path d="M8 12h8" />
                </svg>
              </button>
            ) : null}
            {selected && selectedRender === 'table' ? (
              <button
                type="button"
                title="Table rows"
                aria-label="Table rows"
                aria-pressed={activeDock === 'table'}
                onClick={() => setActiveDock((current) => (current === 'table' ? null : 'table'))}
                className={`inline-flex h-11 w-11 items-center justify-center rounded-lg border shadow-sm transition-colors ${
                  activeDock === 'table'
                    ? 'border-[var(--color-ink)] bg-[var(--color-ink)] text-white'
                    : 'border-[var(--color-line)] bg-white text-[var(--color-muted)] hover:text-[var(--color-ink)]'
                }`}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden>
                  <rect x="3" y="4" width="18" height="16" rx="2" />
                  <path d="M3 10h18" />
                  <path d="M9 4v16" />
                </svg>
              </button>
            ) : null}
          </div>

          {activeDock ? (
            <div
              data-artboard-ui="1"
              onWheel={(event) => event.stopPropagation()}
              className={`absolute bottom-3 left-16 top-3 z-20 flex flex-col gap-3 overflow-y-auto bg-transparent pr-1 ${
                activeDock === 'table' ? 'w-60' : 'w-48'
              }`}
            >
              {activeDock === 'layers' ? (
                <div className="flex flex-col gap-1.5">
                  <FieldLabel>On page</FieldLabel>
                  {template.elements.map((element) => (
                    <div
                      key={element.id}
                      className={`flex items-center rounded-lg border bg-white/95 shadow-sm ${
                        element.id === selectedId
                          ? 'border-[#0d99ff] bg-[#edf4ff] text-[#1a73e8]'
                          : 'border-[var(--color-line)] text-[var(--color-ink)]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedId(element.id)}
                        className="min-w-0 flex-1 truncate px-2.5 py-2 text-left text-[13px] font-semibold"
                      >
                        {elementLabel(element)}
                      </button>
                      {canEdit ? (
                        <button
                          type="button"
                          aria-label={`Remove ${elementLabel(element)}`}
                          onClick={() => removeElement(element.id)}
                          className="mr-1 h-7 w-7 rounded-full text-lg leading-none text-slate-400 hover:bg-slate-100 hover:text-[var(--color-ink)]"
                        >
                          ×
                        </button>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : null}
              {activeDock === 'fields' && canEdit && selected && selectedRender === 'text' ? (
                <div className="flex flex-col gap-1.5">
                  <FieldLabel>Insert field</FieldLabel>
                  <div className="flex flex-wrap gap-1.5">
                    {TEMPLATE_TOKENS.map((item) => (
                      <button
                        key={item.token}
                        type="button"
                        draggable
                        data-token-palette="1"
                        onDragStart={(event) => {
                          activeDraggedToken = item.token;
                          event.dataTransfer.setData('text/doc-token', item.token);
                          event.dataTransfer.effectAllowed = 'copy';
                          setChipDragImage(event, event.currentTarget);
                        }}
                        onDragEnd={() => {
                          activeDraggedToken = null;
                        }}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => insertToken(item.token)}
                        className="cursor-grab rounded-full border border-[#bfdbfe] bg-[#eff6ff] px-2.5 py-1 text-xs font-semibold text-[#1d4ed8] shadow-sm hover:border-[#60a5fa] active:cursor-grabbing"
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
              {activeDock === 'table' && selected && selectedRender === 'table' ? (
                <div className="flex flex-col gap-2.5 rounded-xl border border-[var(--color-line)] bg-white/95 p-4 shadow-sm">
                  <FieldLabel>Table rows</FieldLabel>
                  {TABLE_ROWS.map((row) => {
                    const rows = selected.rows ?? [];
                    const checked = rows.includes(row.key);
                    return (
                      <label
                        key={row.key}
                        className="flex cursor-pointer items-center gap-2.5 py-0.5 text-sm font-medium text-[var(--color-ink)]"
                      >
                        <input
                          type="checkbox"
                          disabled={!canEdit}
                          checked={checked}
                          className="h-4 w-4 cursor-pointer accent-[#1a73e8]"
                          onChange={(event) => {
                            const next = event.target.checked
                              ? TABLE_ROWS.map((r) => r.key).filter((key) => key === row.key || rows.includes(key))
                              : rows.filter((key) => key !== row.key);
                            updateElement(selected.id, { rows: next });
                          }}
                        />
                        {row.label}
                      </label>
                    );
                  })}
                </div>
              ) : null}
              {activeDock === 'add' && canEdit ? (
                <div className="flex flex-col gap-3">
                  <div className="flex flex-col gap-1.5">
                    <FieldLabel>Elements</FieldLabel>
                    {available
                      .filter((presetKind) => presetKind === 'text' || presetKind === 'line' || presetKind === 'image' || presetKind === 'detailsTable')
                      .map((presetKind) => (
                        <button
                          key={presetKind}
                          type="button"
                          draggable={presetKind !== 'image'}
                          onClick={() => (presetKind === 'image' ? openImagePicker() : addElement(presetKind))}
                          onDragStart={(event) => {
                            if (presetKind === 'image') return;
                            event.dataTransfer.setData('text/doc-element', presetKind);
                            event.dataTransfer.effectAllowed = 'copy';
                          }}
                          className="flex cursor-grab items-center gap-2 rounded-lg border border-dashed border-slate-300 bg-white/90 px-2.5 py-2 text-left text-[13px] font-semibold text-slate-600 shadow-sm hover:bg-white hover:text-[var(--color-ink)] active:cursor-grabbing"
                        >
                          <span className="font-bold text-[#1a73e8]">+</span>
                          {presetFor(presetKind).label}
                        </button>
                      ))}
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <FieldLabel>Club &amp; document</FieldLabel>
                    {available
                      .filter((presetKind) => presetKind !== 'text' && presetKind !== 'line' && presetKind !== 'image' && presetKind !== 'detailsTable')
                      .map((presetKind) => (
                        <button
                          key={presetKind}
                          type="button"
                          draggable
                          onClick={() => addElement(presetKind)}
                          onDragStart={(event) => {
                            event.dataTransfer.setData('text/doc-element', presetKind);
                            event.dataTransfer.effectAllowed = 'copy';
                          }}
                          className="flex cursor-grab items-center gap-2 rounded-lg border border-dashed border-slate-300 bg-white/90 px-2.5 py-2 text-left text-[13px] font-semibold text-slate-600 shadow-sm hover:bg-white hover:text-[var(--color-ink)] active:cursor-grabbing"
                        >
                          <span className="font-bold text-[#1a73e8]">+</span>
                          {presetFor(presetKind).label}
                        </button>
                      ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
          {selectedIds.length > 1 && canEdit ? (
            <div
              data-artboard-ui="1"
              onMouseDown={(event) => event.preventDefault()}
              onPointerDown={(event) => event.stopPropagation()}
              className="absolute left-1/2 top-3 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full border border-[var(--color-line)] bg-white px-3 py-1.5 shadow-[0_8px_24px_rgba(15,23,42,0.12)]"
            >
              <span className="text-xs font-semibold text-[var(--color-ink)]">{selectedIds.length} selected</span>
              <span className="h-5 w-px bg-[var(--color-line)]" aria-hidden />
              <button
                type="button"
                title="Remove selected elements"
                aria-label="Remove selected elements"
                onClick={() => {
                  commit({
                    ...template,
                    elements: template.elements.filter((item) => !selectedIds.includes(item.id)),
                  });
                  setSelectedIds([]);
                }}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--color-muted)] hover:bg-red-50 hover:text-[var(--color-danger,#dc2626)]"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden>
                  <path d="M3 6h18" />
                  <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
                  <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                </svg>
              </button>
            </div>
          ) : selected && canEdit ? (
            <div
              data-artboard-ui="1"
              onMouseDown={(event) => event.preventDefault()}
              onPointerDown={(event) => event.stopPropagation()}
              className="absolute left-1/2 top-3 z-30 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-[var(--color-line)] bg-white px-2.5 py-1.5 shadow-[0_8px_24px_rgba(15,23,42,0.12)]"
            >
              {selectedRender === 'text' || selectedRender === 'table' ? (
                <>
                  <Stepper
                    value={selected.fontSize ?? 11}
                    options={FONT_SIZES}
                    onChange={(fontSize) => updateElement(selected.id, { fontSize })}
                  />
                  <span className="h-5 w-px bg-[var(--color-line)]" aria-hidden />
                  <ToggleChip
                    title="Bold"
                    active={Boolean(selected.bold)}
                    onClick={() => updateElement(selected.id, { bold: !selected.bold })}
                  >
                    B
                  </ToggleChip>
                  <ToggleChip
                    title="Italic"
                    active={Boolean(selected.italic)}
                    onClick={() => updateElement(selected.id, { italic: !selected.italic })}
                  >
                    <span className="italic">I</span>
                  </ToggleChip>
                  <span className="h-5 w-px bg-[var(--color-line)]" aria-hidden />
                  {(['left', 'center', 'right'] as const).map((align) => (
                    <ToggleChip
                      key={align}
                      title={`Align ${align}`}
                      active={(selected.align ?? 'left') === align}
                      onClick={() => updateElement(selected.id, { align })}
                    >
                      <AlignIcon align={align} />
                    </ToggleChip>
                  ))}
                  <span className="h-5 w-px bg-[var(--color-line)]" aria-hidden />
                  <input
                    type="color"
                    aria-label="Text colour"
                    value={selected.color ?? '#111111'}
                    onChange={(event) => updateElement(selected.id, { color: event.target.value })}
                    className="h-8 w-8 cursor-pointer overflow-hidden rounded-full border border-[var(--color-line)] bg-white p-1"
                  />
                  <div className="inline-grid h-8 grid-cols-2 items-center gap-0.5 rounded-full border border-[var(--color-line)] bg-[var(--color-bg)] p-0.5">
                    {(['serif', 'sans'] as const).map((font) => (
                      <button
                        key={font}
                        type="button"
                        onClick={() => updateElement(selected.id, { font })}
                        className={`h-full rounded-full px-3 text-xs font-semibold ${
                          (selected.font ?? 'serif') === font ? 'bg-[var(--color-ink)] text-white' : 'text-[var(--color-muted)]'
                        }`}
                        style={{ fontFamily: font === 'serif' ? '"Times New Roman", serif' : 'Helvetica, Arial, sans-serif' }}
                      >
                        {font === 'serif' ? 'Serif' : 'Sans'}
                      </button>
                    ))}
                  </div>
                </>
              ) : selectedRender === 'line' ? (
                <>
                  <Stepper
                    value={selected.thickness ?? 1}
                    options={[0.5, 0.75, 1, 1.5, 2, 3, 4, 6]}
                    format={(v) => `${v}pt`}
                    onChange={(thickness) => updateElement(selected.id, { thickness })}
                  />
                  <input
                    type="color"
                    aria-label="Line colour"
                    value={selected.color ?? '#F2CF1D'}
                    onChange={(event) => updateElement(selected.id, { color: event.target.value })}
                    className="h-8 w-8 cursor-pointer overflow-hidden rounded-full border border-[var(--color-line)] bg-white p-1"
                  />
                </>
              ) : selectedRender === 'image' ? (
                <button
                  type="button"
                  onClick={() => openImagePicker(selected.id)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--color-line)] bg-white px-3 text-xs font-semibold text-[var(--color-ink)] hover:bg-slate-50"
                >
                  Replace image
                </button>
              ) : (
                <span className="px-2 text-xs font-semibold text-[var(--color-ink)]">{elementLabel(selected)}</span>
              )}
              <span className="h-5 w-px bg-[var(--color-line)]" aria-hidden />
              <button
                type="button"
                title="Remove element"
                aria-label="Remove element"
                onClick={() => removeElement(selected.id)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--color-muted)] hover:bg-red-50 hover:text-[var(--color-danger,#dc2626)]"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden>
                  <path d="M3 6h18" />
                  <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
                  <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                </svg>
              </button>
            </div>
          ) : null}

          <div
            ref={canvasRef}
            className="relative shrink-0 bg-white shadow-[0_22px_48px_rgba(15,23,42,0.14),0_0_0_1px_rgba(15,23,42,0.06)]"
            style={{
              height: 'min(calc(100% - 16px), 840px)',
              maxWidth: 'calc(100% - 16px)',
              aspectRatio: '210 / 297',
              containerType: 'inline-size',
              transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`,
              transformOrigin: 'center center',
            }}
            onPointerDown={(event) => {
              if (event.target !== event.currentTarget || event.button !== 0) return;
              event.stopPropagation();
              setEditingId(null);
              setSelectedIds([]);
              if (!canEdit) return;
              const point = pointToPercent(event.clientX, event.clientY);
              const nextMq: MarqueeState = {
                startX: clamp(point.x, 0, 100),
                startY: clamp(point.y, 0, 100),
                currentX: clamp(point.x, 0, 100),
                currentY: clamp(point.y, 0, 100),
              };
              marqueeRef.current = nextMq;
              setMarquee(nextMq);
            }}
            onDragOver={(event) => {
              if (!canEdit) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = 'copy';
            }}
            onDrop={(event) => {
              if (!canEdit) return;
              event.preventDefault();
              const presetKind = event.dataTransfer.getData('text/doc-element');
              if (!presetKind) return;
              const point = pointToPercent(event.clientX, event.clientY);
              addElement(presetKind, { x: round(clamp(point.x - 4, 0, 95)), y: round(clamp(point.y - 1, 0, 98)) });
            }}
          >
            {template.elements.map((element) => {
              const isSelected = selectedIds.includes(element.id);
              const isSingleSelected = selectedIds.length === 1 && isSelected;
              const isEditing = element.id === editingId;
              const isText = renderKind(element) === 'text';
              const isTable = renderKind(element) === 'table';
              return (
                <div
                  key={element.id}
                  data-artboard-el="1"
                  role="button"
                  tabIndex={0}
                  onPointerDown={(event) => {
                    if (isEditing) return;
                    startDrag(event, element, 'move');
                  }}
                  onClick={(event) => {
                    if (event.shiftKey) return;
                    if (selectedIds.length > 1 && selectedIds.includes(element.id)) {
                      if (!didDragRef.current) setSelectedId(element.id);
                      didDragRef.current = false;
                      return;
                    }
                    setSelectedId(element.id);
                    if (canEdit && isText && !didDragRef.current) {
                      setEditingId(element.id);
                    }
                    didDragRef.current = false;
                  }}
                  onDragOver={(event) => {
                    if (!canEdit || !isText || !event.dataTransfer.types.includes('text/doc-token')) return;
                    event.preventDefault();
                    event.stopPropagation();
                    event.dataTransfer.dropEffect = 'copy';
                  }}
                  onDrop={(event) => {
                    if (!canEdit || !isText || isEditing) return;
                    const token = event.dataTransfer.getData('text/doc-token');
                    if (!token) return;
                    event.preventDefault();
                    event.stopPropagation();
                    const current = element.text ?? '';
                    updateElement(element.id, { text: appendTokenWithSpacing(current, token) });
                    setSelectedId(element.id);
                    setEditingId(element.id);
                  }}
                  className={`absolute ${isEditing ? 'select-text' : 'select-none'} ${
                    canEdit ? (isEditing ? 'cursor-text' : 'cursor-move') : 'cursor-default'
                  } ${
                    isSelected
                      ? 'z-10 outline outline-[1.5px] outline-[#0d99ff]'
                      : 'outline outline-1 outline-transparent hover:outline-[#0d99ff]/40'
                  }`}
                  style={{
                    left: `${element.x}%`,
                    top: `${element.y}%`,
                    width: `${element.w}%`,
                    height: isTable ? 'auto' : `${element.h}%`,
                    minHeight: isTable ? `${element.h}%` : undefined,
                    touchAction: isEditing ? 'auto' : 'none',
                  }}
                >
                  <div className={`h-full w-full ${isTable ? '' : 'overflow-visible'}`}>
                    {isEditing && isText ? (
                      <InlineTokenEditor
                        editorRef={inlineEditorRef}
                        value={element.text ?? ''}
                        style={textStyle(element)}
                        onChange={(next) => updateElement(element.id, { text: next })}
                        onDone={() => setEditingId((cur) => (cur === element.id ? null : cur))}
                      />
                    ) : (
                      <ElementPreview element={element} tokens={tokens} logoData={data.logoData} />
                    )}
                  </div>
                  {isSingleSelected && canEdit ? (
                    <>
                      <span
                        title="Drag to move (or press Esc + Arrow keys)"
                        onPointerDown={(event) => {
                          setEditingId(null);
                          (document.activeElement as HTMLElement | null)?.blur?.();
                          startDrag(event, element, 'move');
                        }}
                        className="absolute bottom-full left-1/2 flex h-6 -translate-x-1/2 cursor-grab items-center rounded-t-md bg-[#0d99ff] px-3 text-white shadow-sm active:cursor-grabbing"
                      >
                        <svg viewBox="0 0 16 16" fill="currentColor" className="h-3.5 w-3.5" aria-hidden>
                          <circle cx="4" cy="5" r="1.35" />
                          <circle cx="8" cy="5" r="1.35" />
                          <circle cx="12" cy="5" r="1.35" />
                          <circle cx="4" cy="11" r="1.35" />
                          <circle cx="8" cy="11" r="1.35" />
                          <circle cx="12" cy="11" r="1.35" />
                        </svg>
                      </span>
                      <span
                        onPointerDown={(event) => {
                          setEditingId(null);
                          startDrag(event, element, 'resize');
                        }}
                        className="absolute -bottom-[5px] -right-[5px] h-2.5 w-2.5 cursor-nwse-resize border-[1.5px] border-[#0d99ff] bg-white"
                      />
                    </>
                  ) : null}
                </div>
              );
            })}
            {marquee ? (
              <div
                className="pointer-events-none absolute z-30 border-[1.5px] border-[#0d99ff] bg-[#0d99ff]/10"
                style={{
                  left: `${Math.min(marquee.startX, marquee.currentX)}%`,
                  top: `${Math.min(marquee.startY, marquee.currentY)}%`,
                  width: `${Math.abs(marquee.currentX - marquee.startX)}%`,
                  height: `${Math.abs(marquee.currentY - marquee.startY)}%`,
                }}
              />
            ) : null}
          </div>
        </div>
        )}
      </div>

      <DocumentShareModal
        open={preview != null}
        document={preview}
        onOpenChange={(open) => {
          if (!open) setPreview(null);
        }}
      />

      <ConfirmDialog
        open={pendingDelete != null}
        title="Delete document?"
        description={pendingDelete ? `Are you sure you want to delete "${pendingDelete.name}"? This cannot be undone.` : ''}
        confirmLabel="Yes, delete"
        confirmLoading={removeDoc.isPending}
        danger
        onConfirm={() => {
          if (pendingDelete) removeDoc.mutate(pendingDelete.id);
        }}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null);
        }}
      />
    </div>
  );
}

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { cn } from './cn.js';

const triggerClass =
  'inline-flex h-11 w-full min-w-0 cursor-pointer items-center justify-between gap-3 rounded-[var(--radius-sm)] border border-[var(--color-line)] bg-[var(--color-surface)] pl-3.5 pr-[18px] text-left text-[15px] outline-none transition-colors hover:border-[var(--color-brand)]/45 focus-visible:border-[var(--color-brand)] focus-visible:ring-2 focus-visible:ring-[var(--color-brand)]/20 disabled:cursor-not-allowed disabled:opacity-50 data-[state=open]:border-[var(--color-brand)] data-[state=open]:ring-2 data-[state=open]:ring-[var(--color-brand)]/20';

export type ChoiceOption = {
  value: string;
  label: string;
};

function filterChoices(options: readonly ChoiceOption[], query: string): ChoiceOption[] {
  const needle = query.trim().toLowerCase();
  if (!needle) {
    return [...options];
  }
  const starts: ChoiceOption[] = [];
  const contains: ChoiceOption[] = [];
  for (const option of options) {
    const label = option.label.toLowerCase();
    if (label.startsWith(needle)) {
      starts.push(option);
    } else if (label.includes(needle)) {
      contains.push(option);
    }
  }
  return [...starts, ...contains];
}

export function ChoiceSelect({
  id,
  value,
  options,
  onChange,
  disabled,
  placeholder = 'Select',
}: {
  id?: string;
  value: string;
  options: readonly ChoiceOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  placeholder?: string;
}) {
  const listId = useId();
  const searchRef = useRef<HTMLInputElement>(null);
  const activeRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const selectedIndex = Math.max(0, options.findIndex((item) => item.value === value));
  const selected = options.find((item) => item.value === value);
  const filtered = useMemo(() => filterChoices(options, query), [options, query]);
  const safeActiveIndex =
    filtered.length === 0 ? -1 : Math.min(Math.max(activeIndex, 0), filtered.length - 1);

  useEffect(() => {
    if (!open) return;
    activeRef.current?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open, query]);

  function pick(next: string) {
    onChange(next);
    setOpen(false);
  }

  function moveActive(delta: number) {
    if (filtered.length === 0) return;
    setActiveIndex((current) => {
      const base = Math.min(Math.max(current, 0), filtered.length - 1);
      return (base + delta + filtered.length) % filtered.length;
    });
  }

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        if (disabled) return;
        if (next) {
          setQuery('');
          setActiveIndex(selectedIndex);
        } else {
          setQuery('');
        }
        setOpen(next);
      }}
    >
      <Popover.Trigger asChild>
        <button
          type="button"
          id={id}
          disabled={disabled}
          className={triggerClass}
          aria-haspopup="listbox"
        >
          <span className={cn('min-w-0 truncate', !selected && 'text-[var(--color-muted)]')}>
            {selected?.label ?? placeholder}
          </span>
          <svg
            viewBox="0 0 20 20"
            fill="none"
            className={cn(
              'h-4 w-4 shrink-0 text-[var(--color-muted)] transition-transform',
              open && 'rotate-180',
            )}
            aria-hidden
          >
            <path
              d="M5 7.5 10 12.5 15 7.5"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          side="bottom"
          sideOffset={6}
          collisionPadding={16}
          className="z-[1300] min-w-[max(var(--radix-popover-trigger-width),240px)] max-w-[min(380px,calc(100vw-32px))] overflow-hidden rounded-[var(--radius-sm)] border border-[var(--color-line)] bg-[var(--color-surface)] shadow-[var(--shadow-card)] outline-none"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            searchRef.current?.focus();
          }}
          onClick={(event) => event.stopPropagation()}
        >
          <div className="border-b border-[var(--color-line)] p-2">
            <input
              ref={searchRef}
              value={query}
              role="combobox"
              aria-expanded={open}
              aria-controls={listId}
              aria-label="Search options"
              aria-activedescendant={
                safeActiveIndex >= 0 ? `${listId}-${safeActiveIndex}` : undefined
              }
              placeholder="Search…"
              autoComplete="off"
              className="h-9 w-full rounded-[var(--radius-sm)] border border-[var(--color-line)] bg-[var(--color-bg)] px-3 text-sm outline-none focus:border-[var(--color-brand)]"
              onChange={(event) => {
                setQuery(event.target.value);
                setActiveIndex(0);
              }}
              onKeyDown={(event) => {
                if (event.key === 'ArrowDown') {
                  event.preventDefault();
                  moveActive(1);
                } else if (event.key === 'ArrowUp') {
                  event.preventDefault();
                  moveActive(-1);
                } else if (event.key === 'Home') {
                  event.preventDefault();
                  setActiveIndex(0);
                } else if (event.key === 'End') {
                  event.preventDefault();
                  setActiveIndex(Math.max(0, filtered.length - 1));
                } else if (event.key === 'Enter') {
                  event.preventDefault();
                  const item = filtered[safeActiveIndex];
                  if (item) pick(item.value);
                }
              }}
            />
          </div>
          <ul id={listId} role="listbox" className="max-h-72 overflow-auto py-1">
            {filtered.length === 0 ? (
              <li className="px-3.5 py-3 text-sm text-[var(--color-muted)]">
                {query.trim() ? `No results for "${query.trim()}"` : 'No options'}
              </li>
            ) : (
              filtered.map((item, index) => {
                const isSelected = item.value === value;
                const active = index === safeActiveIndex;
                return (
                  <li key={`${item.value}-${index}`}>
                    <button
                      ref={active ? activeRef : undefined}
                      id={`${listId}-${index}`}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      className={cn(
                        'flex w-full items-center gap-3 px-3.5 py-2 text-left text-sm',
                        active && 'bg-[var(--color-bg)]',
                        isSelected && 'font-medium text-[var(--color-brand-strong)]',
                      )}
                      onMouseEnter={() => setActiveIndex(index)}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={(event) => {
                        event.stopPropagation();
                        pick(item.value);
                      }}
                    >
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>
                      <span className="grid h-4 w-4 shrink-0 place-items-center" aria-hidden>
                        {isSelected ? (
                          <svg
                            viewBox="0 0 20 20"
                            fill="none"
                            className="h-4 w-4 text-[var(--color-brand)]"
                          >
                            <path
                              d="m5 10.5 3.2 3.2 6.8-7.4"
                              stroke="currentColor"
                              strokeWidth="1.75"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                        ) : null}
                      </span>
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { CSSProperties, FocusEvent, MouseEvent } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { cn } from './cn.js';

export type LiveSearchSelectOption = {
  value: string;
  label: string;
  disabled?: boolean;
};

const triggerBase =
  'inline-flex w-full min-w-0 cursor-pointer items-center justify-between gap-3 rounded-[var(--radius-sm)] border border-[var(--color-line)] bg-[var(--color-surface)] text-left text-[var(--color-ink)] outline-none transition-colors hover:border-[var(--color-brand)]/45 focus-visible:border-[var(--color-brand)] focus-visible:ring-2 focus-visible:ring-[var(--color-brand)]/20 disabled:cursor-not-allowed disabled:opacity-50 data-[state=open]:border-[var(--color-brand)] data-[state=open]:ring-2 data-[state=open]:ring-[var(--color-brand)]/20';

function filterOptions(
  options: readonly LiveSearchSelectOption[],
  query: string,
): LiveSearchSelectOption[] {
  const needle = query.trim().toLowerCase();
  if (!needle) {
    return [...options];
  }
  const starts: LiveSearchSelectOption[] = [];
  const contains: LiveSearchSelectOption[] = [];
  for (const option of options) {
    const label = option.label.toLowerCase();
    const value = option.value.toLowerCase();
    if (label.startsWith(needle) || value.startsWith(needle)) {
      starts.push(option);
    } else if (label.includes(needle) || value.includes(needle)) {
      contains.push(option);
    }
  }
  return [...starts, ...contains];
}

/**
 * The standard dropdown for the whole system: a select-style trigger that
 * opens a live-search popover. Typing in the search box filters the options
 * instantly, with arrow-key / Enter support and a check on the selected item.
 */
export function LiveSearchSelect({
  id,
  name,
  value,
  defaultValue,
  options,
  onChange,
  disabled,
  placeholder = 'Select…',
  searchPlaceholder = 'Search…',
  className,
  style,
  size = 'default',
  required,
  onClick,
  onFocus,
  'aria-label': ariaLabel,
}: {
  id?: string;
  name?: string;
  value?: string;
  defaultValue?: string;
  options: readonly LiveSearchSelectOption[];
  onChange?: (value: string) => void;
  disabled?: boolean;
  placeholder?: string;
  searchPlaceholder?: string;
  className?: string;
  style?: CSSProperties;
  size?: 'default' | 'compact';
  required?: boolean;
  onClick?: (event: MouseEvent<HTMLButtonElement>) => void;
  onFocus?: (event: FocusEvent<HTMLButtonElement>) => void;
  'aria-label'?: string;
}) {
  const listId = useId();
  const searchRef = useRef<HTMLInputElement>(null);
  const activeRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [internalValue, setInternalValue] = useState<string>(defaultValue ?? '');

  const controlled = value !== undefined;
  const currentValue = controlled ? value : internalValue;

  // Uncontrolled selects (native behaviour) snap to the first enabled option
  // once options arrive and the current value is not among them.
  useEffect(() => {
    if (controlled || options.length === 0) {
      return;
    }
    if (!options.some((option) => option.value === internalValue)) {
      const first = options.find((option) => !option.disabled);
      if (first) {
        setInternalValue(first.value);
      }
    }
  }, [controlled, internalValue, options]);

  const selected = options.find((option) => option.value === currentValue);
  const filtered = useMemo(() => filterOptions(options, query), [options, query]);
  const safeActiveIndex =
    filtered.length === 0 ? -1 : Math.min(Math.max(activeIndex, 0), filtered.length - 1);

  useEffect(() => {
    if (!open) return;
    activeRef.current?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open, query]);

  const pick = (next: string) => {
    if (!controlled) {
      setInternalValue(next);
    }
    onChange?.(next);
    setOpen(false);
  };

  const moveActive = (delta: number) => {
    if (filtered.length === 0) return;
    let next = safeActiveIndex;
    for (let step = 0; step < filtered.length; step += 1) {
      next = (next + delta + filtered.length) % filtered.length;
      if (!filtered[next]?.disabled) {
        break;
      }
    }
    setActiveIndex(next);
  };

  const jumpActive = (toLast: boolean) => {
    if (filtered.length === 0) return;
    if (toLast) {
      for (let index = filtered.length - 1; index >= 0; index -= 1) {
        if (!filtered[index]?.disabled) {
          setActiveIndex(index);
          return;
        }
      }
    } else {
      for (let index = 0; index < filtered.length; index += 1) {
        if (!filtered[index]?.disabled) {
          setActiveIndex(index);
          return;
        }
      }
    }
  };

  const triggerClass = cn(
    triggerBase,
    size === 'compact'
      ? 'h-9 pl-2.5 pr-[14px] text-[13px] font-bold'
      : 'h-11 pl-3.5 pr-[18px] text-[15px]',
    className,
  );

  return (
    <>
      {name ? <input type="hidden" name={name} value={currentValue} readOnly /> : null}
      <Popover.Root
        open={open}
        onOpenChange={(next) => {
          if (disabled) return;
          if (next) {
            setQuery('');
            const selectedIndex = options.findIndex((option) => option.value === currentValue);
            setActiveIndex(selectedIndex >= 0 ? selectedIndex : 0);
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
            style={style}
            aria-label={ariaLabel}
            aria-required={required || undefined}
            aria-haspopup="listbox"
            onClick={onClick}
            onFocus={onFocus}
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
            className={cn(
              'z-[1300] max-w-[min(380px,calc(100vw-32px))] overflow-hidden rounded-[var(--radius-sm)] border border-[var(--color-line)] bg-[var(--color-surface)] shadow-[var(--shadow-card)] outline-none',
              size === 'compact'
                ? 'min-w-[max(var(--radix-popover-trigger-width),140px)]'
                : 'min-w-[max(var(--radix-popover-trigger-width),240px)]',
            )}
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
                aria-label={ariaLabel ? `Search ${ariaLabel}` : 'Search options'}
                aria-activedescendant={
                  safeActiveIndex >= 0 ? `${listId}-${safeActiveIndex}` : undefined
                }
                placeholder={searchPlaceholder}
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
                    jumpActive(false);
                  } else if (event.key === 'End') {
                    event.preventDefault();
                    jumpActive(true);
                  } else if (event.key === 'Enter') {
                    event.preventDefault();
                    const item = filtered[safeActiveIndex];
                    if (item && !item.disabled) {
                      pick(item.value);
                    }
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
                  const isSelected = item.value === currentValue;
                  const active = index === safeActiveIndex;
                  return (
                    <li key={`${item.value}-${index}`}>
                      <button
                        ref={active ? activeRef : undefined}
                        id={`${listId}-${index}`}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        disabled={item.disabled}
                        className={cn(
                          'flex w-full items-center gap-3 px-3.5 py-2 text-left text-sm disabled:cursor-not-allowed disabled:opacity-45',
                          active && 'bg-[var(--color-bg)]',
                          isSelected && 'font-medium text-[var(--color-brand-strong)]',
                        )}
                        onMouseEnter={() => {
                          if (!item.disabled) {
                            setActiveIndex(index);
                          }
                        }}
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
    </>
  );
}

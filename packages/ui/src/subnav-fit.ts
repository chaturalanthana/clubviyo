export type SubnavFitEntry = {
  key: string;
  kind: 'label' | 'item';
  active?: boolean;
};

/** Choose which subnav entries stay in the bar. The active item stays visible. */
export function arrangeSubnav<T extends SubnavFitEntry>(entries: T[], fitCount: number) {
  if (fitCount >= entries.length) {
    return { visible: entries, overflow: [] as T[] };
  }
  const count = Math.max(0, Math.min(fitCount, entries.length));
  const visible = entries.slice(0, count);
  const overflow = entries.slice(count);
  const activeIndex = entries.findIndex((entry) => entry.active);
  if (activeIndex < 0 || activeIndex < count) {
    return trimTrailingLabel(visible, overflow);
  }
  const active = entries[activeIndex]!;
  const nextVisible = visible.filter((entry) => entry.key !== active.key);
  const displaced = nextVisible.pop();
  const nextOverflow = [
    ...(displaced ? [displaced] : []),
    ...overflow.filter((entry) => entry.key !== active.key),
  ];
  return trimTrailingLabel([...nextVisible, active], nextOverflow);
}

function trimTrailingLabel<T extends SubnavFitEntry>(visible: T[], overflow: T[]) {
  const nextVisible = [...visible];
  const nextOverflow = [...overflow];
  while (nextVisible.length > 0 && nextVisible[nextVisible.length - 1]?.kind === 'label') {
    const label = nextVisible.pop();
    if (label) nextOverflow.unshift(label);
  }
  return { visible: nextVisible, overflow: nextOverflow };
}

/** How many leading entries fit before a More control is required. */
export function countFittingEntries(widths: number[], available: number, moreWidth: number) {
  if (available <= 0) return 0;
  let used = 0;
  for (let index = 0; index < widths.length; index += 1) {
    const width = widths[index] ?? 0;
    const remaining = widths.length - index - 1;
    const reserve = remaining > 0 ? moreWidth : 0;
    if (used + width + reserve > available) return index;
    used += width;
  }
  return widths.length;
}

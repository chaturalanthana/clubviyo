import {
  ACCESS_GROUPS,
  ACCESS_MATRIX_COLUMNS,
  toPermissionKey,
  type PermissionAction,
  type PermissionScope,
} from '@cluberp/shared';

const VISIBLE_GROUPS = ACCESS_GROUPS.map((group) => ({
  ...group,
  modules: group.modules.filter((m) => m.id !== 'notifications'),
})).filter((group) => group.modules.length > 0);

const ALL_KEYS = VISIBLE_GROUPS.flatMap((group) =>
  group.modules.flatMap((item) => item.actions.map((action) => toPermissionKey(item.scope, action))),
);

export function UserAccessMatrix({
  value,
  onChange,
}: {
  value: string[];
  onChange: (next: string[]) => void;
}) {
  const selected = new Set(value);

  const toggleCell = (scope: PermissionScope, actions: readonly PermissionAction[], action: PermissionAction, checked: boolean) => {
    const next = new Set(selected);
    const key = toPermissionKey(scope, action);
    if (checked) {
      next.add(key);
      if (action !== 'view' && actions.includes('view')) {
        next.add(toPermissionKey(scope, 'view'));
      }
    } else {
      next.delete(key);
      if (action === 'view') {
        for (const a of actions) {
          next.delete(toPermissionKey(scope, a));
        }
      }
    }
    onChange([...next]);
  };

  const toggleRow = (scope: PermissionScope, actions: readonly PermissionAction[], checked: boolean) => {
    const next = new Set(selected);
    for (const action of actions) {
      const key = toPermissionKey(scope, action);
      if (checked) next.add(key);
      else next.delete(key);
    }
    onChange([...next]);
  };

  const toggleColumn = (action: PermissionAction, checked: boolean) => {
    const next = new Set(selected);
    for (const group of VISIBLE_GROUPS) {
      for (const item of group.modules) {
        if (!item.actions.includes(action as never)) continue;
        const key = toPermissionKey(item.scope, action);
        if (checked) {
          next.add(key);
          if (action !== 'view' && item.actions.includes('view')) {
            next.add(toPermissionKey(item.scope, 'view'));
          }
        } else {
          next.delete(key);
          if (action === 'view') {
            for (const a of item.actions) next.delete(toPermissionKey(item.scope, a));
          }
        }
      }
    }
    onChange([...next]);
  };

  const activeCount = ALL_KEYS.filter((k) => selected.has(k)).length;

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold text-[var(--color-ink)]">Page &amp; function access</span>
          <span className="rounded-md bg-[var(--color-bg)] px-2 py-0.5 text-xs font-semibold text-[var(--color-muted)]">
            {activeCount} / {ALL_KEYS.length}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onChange([...ALL_KEYS])}
            className="rounded-md border border-[var(--color-line)] bg-white px-2.5 py-1 text-xs font-semibold text-[var(--color-ink)] hover:bg-[var(--color-bg)]"
          >
            Select all
          </button>
          <button
            type="button"
            onClick={() => onChange([])}
            className="rounded-md border border-[var(--color-line)] bg-white px-2.5 py-1 text-xs font-semibold text-[var(--color-muted)] hover:bg-[var(--color-bg)] hover:text-[var(--color-ink)]"
          >
            Clear all
          </button>
        </div>
      </div>

      <div className="overflow-auto rounded-xl border border-[var(--color-line)] bg-white">
        <table className="w-full text-left text-sm">
          <thead className="sticky top-0 z-10 border-b border-[var(--color-line)] bg-[var(--color-bg)]">
            <tr>
              <th className="px-3.5 py-2.5 text-xs font-bold uppercase tracking-wider text-[var(--color-muted)]">
                Page / Module
              </th>
              <th className="w-16 px-2 py-2.5 text-center text-xs font-bold uppercase tracking-wider text-[var(--color-muted)]">
                All
              </th>
              {ACCESS_MATRIX_COLUMNS.map((column) => {
                const colKeys = VISIBLE_GROUPS.flatMap((g) =>
                  g.modules
                    .filter((m) => m.actions.includes(column.action))
                    .map((m) => toPermissionKey(m.scope, column.action)),
                );
                const allChecked = colKeys.length > 0 && colKeys.every((k) => selected.has(k));
                return (
                  <th
                    key={column.action}
                    className="w-20 px-2 py-2.5 text-center text-xs font-bold uppercase tracking-wider text-[var(--color-muted)]"
                  >
                    <label className="inline-flex cursor-pointer flex-col items-center gap-1">
                      <span>{column.label}</span>
                      <input
                        type="checkbox"
                        checked={allChecked}
                        onChange={(e) => toggleColumn(column.action, e.target.checked)}
                        className="h-3.5 w-3.5 accent-[var(--color-ink)]"
                      />
                    </label>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {VISIBLE_GROUPS.map((group) => (
              <>
                <tr key={`group-${group.id}`} className="border-t border-[var(--color-line)] bg-[var(--color-bg)]/60">
                  <td
                    colSpan={ACCESS_MATRIX_COLUMNS.length + 2}
                    className="px-3.5 py-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--color-muted)]"
                  >
                    {group.label}
                  </td>
                </tr>
                {group.modules.map((item) => {
                  const rowKeys = item.actions.map((a) => toPermissionKey(item.scope, a));
                  const rowAllChecked = rowKeys.length > 0 && rowKeys.every((k) => selected.has(k));
                  return (
                    <tr key={item.id} className="border-t border-[var(--color-line)] hover:bg-[var(--color-bg)]/40">
                      <td className="px-3.5 py-2.5 font-medium text-[var(--color-ink)]">{item.label}</td>
                      <td className="px-2 py-2.5 text-center">
                        <input
                          type="checkbox"
                          checked={rowAllChecked}
                          onChange={(e) => toggleRow(item.scope, item.actions, e.target.checked)}
                          aria-label={`All permissions for ${item.label}`}
                          className="h-4 w-4 accent-[var(--color-ink)]"
                        />
                      </td>
                      {ACCESS_MATRIX_COLUMNS.map((column) => {
                        const allowed = item.actions.includes(column.action);
                        const key = toPermissionKey(item.scope, column.action);
                        return (
                          <td key={column.action} className="px-2 py-2.5 text-center">
                            {allowed ? (
                              <input
                                type="checkbox"
                                checked={selected.has(key)}
                                onChange={(e) => toggleCell(item.scope, item.actions, column.action, e.target.checked)}
                                aria-label={`${column.label} ${item.label}`}
                                className="h-4 w-4 accent-[var(--color-ink)]"
                              />
                            ) : (
                              <span className="text-[var(--color-line)]">—</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

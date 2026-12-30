import { describe, expect, it } from 'vitest';
import { catalogKeysForRole, hasPermission } from './permissions.js';

describe('hasPermission', () => {
  it('matches exact keys and wildcards', () => {
    expect(hasPermission(['players.view'], 'players.view')).toBe(true);
    expect(hasPermission(['players.view'], 'players.edit')).toBe(false);
    expect(hasPermission(['players.*'], 'players.edit')).toBe(true);
  });
});

describe('catalogKeysForRole', () => {
  it('gives admin every catalog key', () => {
    expect(catalogKeysForRole('admin').length).toBeGreaterThan(20);
  });

  it('gives auditor view-only keys', () => {
    expect(catalogKeysForRole('auditor').every((key) => key.endsWith('.view'))).toBe(true);
  });

  it('includes medical view and edit in the catalog', () => {
    expect(catalogKeysForRole('admin')).toEqual(expect.arrayContaining(['medical.view', 'medical.edit']));
    expect(catalogKeysForRole('editor')).toEqual(expect.arrayContaining(['medical.view', 'medical.edit']));
    expect(catalogKeysForRole('auditor')).toContain('medical.view');
    expect(catalogKeysForRole('auditor')).not.toContain('medical.edit');
  });

  it('includes performance keys in the catalog', () => {
    expect(catalogKeysForRole('admin')).toEqual(
      expect.arrayContaining(['performance.view', 'performance.create', 'performance.edit', 'performance.administer']),
    );
    expect(catalogKeysForRole('editor')).toEqual(
      expect.arrayContaining(['performance.view', 'performance.create', 'performance.edit']),
    );
    expect(catalogKeysForRole('editor')).not.toContain('performance.administer');
    expect(catalogKeysForRole('auditor')).toContain('performance.view');
    expect(catalogKeysForRole('auditor')).not.toContain('performance.create');
  });
});

import { describe, expect, it } from 'vitest';
import { highestRole, roleSatisfies } from '@/lib/roles';
import { ROLES, type Role } from '@/types';

/**
 * The role hierarchy (Architecture.md §10): VIEWER ⊂ ANALYST ⊂ MANAGER.
 * Getting this inverted would silently hand a viewer manager privileges, so it is
 * asserted exhaustively rather than by sample.
 */
describe('roleSatisfies', () => {
  const EXPECTED: Record<Role, Record<Role, boolean>> = {
    VIEWER: { VIEWER: true, ANALYST: false, MANAGER: false },
    ANALYST: { VIEWER: true, ANALYST: true, MANAGER: false },
    MANAGER: { VIEWER: true, ANALYST: true, MANAGER: true },
  };

  it('covers every actual/required pair', () => {
    for (const actual of ROLES) {
      for (const required of ROLES) {
        expect(roleSatisfies(actual, required), `${actual} satisfying ${required}`).toBe(
          EXPECTED[actual][required],
        );
      }
    }
  });

  it('is reflexive and never lets a lower role satisfy a higher one', () => {
    for (const role of ROLES) expect(roleSatisfies(role, role)).toBe(true);
    expect(roleSatisfies('VIEWER', 'MANAGER')).toBe(false);
    expect(roleSatisfies('ANALYST', 'MANAGER')).toBe(false);
  });

  it('picks the highest role from a set', () => {
    expect(highestRole(['VIEWER', 'MANAGER', 'ANALYST'])).toBe('MANAGER');
    expect(highestRole(['VIEWER'])).toBe('VIEWER');
    expect(highestRole([])).toBeNull();
  });
});

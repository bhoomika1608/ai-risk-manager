import type { Role } from '@/types';

/**
 * The role hierarchy (Architecture.md §10): VIEWER ⊂ ANALYST ⊂ MANAGER.
 *
 * Pure and dependency-free, so it can be reasoned about and tested without the
 * authentication runtime, and reused anywhere a capability check is needed.
 */

const ROLE_RANK: Record<Role, number> = { VIEWER: 1, ANALYST: 2, MANAGER: 3 };

export function roleSatisfies(actual: Role, required: Role): boolean {
  return ROLE_RANK[actual] >= ROLE_RANK[required];
}

export function highestRole(roles: readonly Role[]): Role | null {
  return roles.reduce<Role | null>(
    (best, role) => (best === null || ROLE_RANK[role] > ROLE_RANK[best] ? role : best),
    null,
  );
}

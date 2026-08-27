/**
 * Reading a set of strings off a stored JSON column.
 *
 * Three query modules were each carrying their own copy of this coercion, which is how
 * they came to disagree: a row written before the engine deduplicated can carry the same
 * identifier twice, and every render site keys on it.
 *
 * Evidence refs, alert member ids, contributing findings and the model-authored lists in
 * an AI output are all *sets* — a repeat carries no information, and it breaks the React
 * key that names the entry. The engine is where duplicate evidence refs are actually
 * prevented (`evaluateAll`); this is the boundary guarantee for rows already stored, for
 * any future writer that is not the engine, and for a model that repeats itself.
 *
 * Order is preserved, so the subject stays first and a chip list still reads
 * subject-then-context.
 */
export function distinctStrings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((entry): entry is string => typeof entry === 'string'))];
}

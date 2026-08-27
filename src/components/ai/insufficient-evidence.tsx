import { AlertTriangle } from 'lucide-react';

/**
 * A named gap in the evidence (PRD §6.2, Design.md §16).
 *
 * Rendered as its own bordered block rather than folded into the prose. The product says
 * "Insufficient evidence" plainly; softening it into a hedge would be exactly the failure
 * this component exists to prevent.
 */
export function InsufficientEvidence({ items }: { items: string[] }) {
  if (items.length === 0) return null;

  return (
    <div className="mt-3 rounded-sm border border-warning bg-surface px-3 py-2">
      <p className="flex items-center gap-1.5 text-micro uppercase text-warning">
        <AlertTriangle className="size-3.5" aria-hidden />
        Insufficient evidence
      </p>
      <ul className="mt-1 space-y-0.5">
        {items.map((item) => (
          <li key={item} className="text-body-sm text-fg-2">
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}

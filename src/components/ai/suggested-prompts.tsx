'use client';

/**
 * Openers for the copilot (Design.md §16).
 *
 * The four questions from Phases.md Phase 7, so the demo never depends on typing. All
 * four are investigative rather than imperative, which teaches what this box is for:
 * asking about evidence, not issuing actions.
 */
const PROMPTS = [
  'Why was this flagged?',
  'Show me similar transactions',
  'Is this part of a larger pattern?',
  'What should I verify?',
] as const;

export function SuggestedPrompts({
  onSelect,
  disabled,
}: {
  onSelect: (prompt: string) => void;
  disabled: boolean;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {PROMPTS.map((prompt) => (
        <button
          key={prompt}
          type="button"
          disabled={disabled}
          onClick={() => onSelect(prompt)}
          className="rounded-xs border border-line px-2 py-1 text-body-sm text-fg-2 hover:border-line-strong hover:text-fg disabled:opacity-50"
        >
          {prompt}
        </button>
      ))}
    </div>
  );
}

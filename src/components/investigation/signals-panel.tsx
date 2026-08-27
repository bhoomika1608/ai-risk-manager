import { SignalRow } from '@/components/risk/signal-row';
import type { SignalDetail } from '@/types/transactions';

/**
 * The decomposition for the subject payment. Reuses the Design.md §14 signal row rather
 * than a second presentation of the same facts — one layout, used everywhere a score is
 * justified.
 */
export function SignalsPanel({ signals, total }: { signals: SignalDetail[]; total: number }) {
  if (signals.length === 0) {
    return (
      <div className="px-5 pb-5">
        <p className="text-body text-fg">No rules fired on this payment.</p>
        <p className="mt-1 text-body-sm text-fg-3">
          It was evaluated against all {total} rules and matched none of them.
        </p>
      </div>
    );
  }

  return (
    <ul className="px-5 pb-2">
      {signals.map((signal) => (
        <SignalRow key={signal.id} signal={signal} />
      ))}
    </ul>
  );
}

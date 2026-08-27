import { notFound } from 'next/navigation';
import { TokenInventory } from '@/components/dev/token-inventory';

/**
 * Development-only visual verification surface (Phases.md Phase 0, task 9).
 * Rendering both themes on one page is what makes the contrast check possible.
 */
export default function KitchenSinkPage() {
  if (process.env.NODE_ENV === 'production') {
    notFound();
  }

  return (
    <main className="mx-auto max-w-[1600px] space-y-6 px-6 py-8">
      <header>
        <p className="text-micro uppercase text-fg-3">Development</p>
        <h1 className="text-h1 text-fg">Component and token inventory</h1>
      </header>

      <TokenInventory themeLabel="Dark (default)" />

      <div data-theme="light" className="rounded-md">
        <TokenInventory themeLabel="Light" />
      </div>
    </main>
  );
}

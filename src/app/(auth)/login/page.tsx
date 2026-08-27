import { redirect } from 'next/navigation';
import { ShieldAlert } from 'lucide-react';
import { currentActor } from '@/server/auth/guard';
import { LoginForm } from './login-form';
import { NetworkScene } from '@/components/three/network-scene';
import { loginNetwork } from '@/components/three/login-network';

export const metadata = { title: 'Sign in · AI Risk Manager' };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  if (await currentActor()) redirect('/transactions');

  const { next } = await searchParams;

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-base px-6">
      {/*
        The network sits behind the card rather than beside it: the first thing someone
        sees is the shape this product exists to find — a dense, critical cluster inside a
        loose field of ordinary accounts. It is generated, not queried, because sign-in
        happens before there is a session.
      */}
      <div className="absolute inset-0 flex items-center justify-center opacity-60">
        <NetworkScene
          network={loginNetwork()}
          height={780}
          spin={0.13}
          focusOffset={[7.5, 1.5, 6.5]}
          distance={31}
          className="w-full"
        />
      </div>

      {/*
        Keeps the form legible over the scene without hiding it. `pointer-events-none` so
        the network underneath stays draggable everywhere except behind the card itself.
      */}
      <div
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,var(--bg-base)_18%,transparent_72%)]"
        aria-hidden
      />

      <div className="relative w-full max-w-sm">
        <div className="mb-6 flex items-center gap-2.5">
          <ShieldAlert className="size-5 text-primary" aria-hidden />
          <span className="text-label font-semibold tracking-wide text-fg">AI RISK MANAGER</span>
        </div>

        <div className="rounded-md border border-line bg-surface p-6">
          <h1 className="text-h2 text-fg">Sign in</h1>
          <p className="mt-1 mb-5 text-body-sm text-fg-2">
            Risk operations console. All data is synthetic.
          </p>
          <LoginForm next={next ?? null} />
        </div>

        <p className="mt-4 text-body-sm text-fg-3">
          Demo accounts are listed in the project README. This build uses seeded credentials and
          holds no real payment data.
        </p>
      </div>
    </main>
  );
}

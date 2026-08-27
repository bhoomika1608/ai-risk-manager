import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="mx-auto flex max-w-lg flex-col items-start gap-4 px-6 py-24">
      <h1 className="text-h1 text-fg">Page not found</h1>
      <p className="text-body text-fg-2">
        That route does not exist. It may have been renamed or is not yet built.
      </p>
      <Link href="/" className="text-body text-primary underline underline-offset-2">
        Back to start
      </Link>
    </main>
  );
}

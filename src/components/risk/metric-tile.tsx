import Link from 'next/link';
import type { Route } from 'next';
export function MetricTile({
  label,
  value,
  href,
  detail,
}: {
  label: string;
  value: string;
  href: Route;
  detail?: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      className="block min-h-24 rounded-md border border-line bg-surface p-4 transition-colors hover:border-line-strong"
    >
      <p className="text-micro uppercase text-fg-3">{label}</p>
      <p className="mt-1 text-[28px] leading-8 font-semibold tabular text-fg">{value}</p>
      {detail ? <div className="mt-1 text-body-sm text-fg-3">{detail}</div> : null}
    </Link>
  );
}

import type { GeoConcentrationRow } from '@/types/trends';

/**
 * Where the risk is, by city (Design.md §6, sanctioned chart 4).
 *
 * A ranked bar, not a map — an explicit design decision. At this data scale a map looks
 * impressive and communicates less than eight labelled rows.
 *
 * The bar length is the high-risk **share** of the city's own volume, not the raw count.
 * Ranking by count would put the largest city first every time and say nothing; the
 * question an operator is asking is where risk is concentrated, not where volume is.
 */
export function GeoConcentration({ rows }: { rows: GeoConcentrationRow[] }) {
  if (rows.length === 0) {
    return <p className="text-body-sm text-fg-2">No payments in this window.</p>;
  }

  const max = Math.max(...rows.map((row) => row.highRiskShare), 0.0001);

  return (
    <div>
      <ul className="space-y-2">
        {rows.map((row) => (
          <li key={row.city}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-body-sm text-fg-2">{row.city}</span>
              <span className="tabular text-body-sm text-fg-3">
                {row.highRisk} of {row.transactions}
              </span>
            </div>
            <div className="mt-1 h-3 overflow-hidden rounded-xs bg-sunken">
              <div
                className="h-full bg-primary"
                style={{ width: `${(row.highRiskShare / max) * 100}%` }}
                role="img"
                aria-label={`${row.city}: ${(row.highRiskShare * 100).toFixed(1)} percent of payments scored high risk`}
              />
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-micro text-fg-3">
        Bar length is high-risk payments as a share of that city&rsquo;s own volume, scored 60 or
        above.
      </p>
    </div>
  );
}

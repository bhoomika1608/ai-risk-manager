import type { PortfolioOverview } from '@/types/portfolio';
export function RiskTrendChart({ trend }: { trend: PortfolioOverview['trend'] }) {
  if (trend.length === 0)
    return <p className="text-body text-fg-2">No portfolio history is available yet.</p>;
  const width = 600;
  const height = 100;
  const max = Math.max(100, ...trend.map((point) => point.score));
  const points = trend
    .map(
      (point, index) =>
        `${(index / Math.max(1, trend.length - 1)) * width},${height - (point.score / max) * (height - 8)}`,
    )
    .join(' ');
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label="Thirty day portfolio risk score trend"
      className="h-28 w-full overflow-visible"
    >
      <line
        x1="0"
        x2={width}
        y1={height - 60}
        y2={height - 60}
        className="stroke-line-subtle"
        strokeDasharray="3 3"
      />
      <polyline
        fill="none"
        points={points}
        className="stroke-primary"
        strokeWidth="2"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

import type { TimelinePoint } from "../../core/band.ts";
import { formatDateShort } from "../../core/format.ts";
import styles from "./AnalyticsPage.module.css";

function pointCoords(points: TimelinePoint[]) {
  return points.map((pt, i) => ({
    pt,
    x: points.length === 1 ? 400 : 60 + (i * 720) / Math.max(1, points.length - 1),
    y: 150 - (pt.accuracy / 100) * 120,
  }));
}

export function AccuracyTrendChart({ points }: { points: TimelinePoint[] }) {
  if (points.length === 0) return null;
  const coords = pointCoords(points);

  return (
    <section className={styles.panel} style={{ marginBottom: 18 }}>
      <div className={styles.panelHead}>
        <h2 className={styles.panelTitle}>近期作答正确率走势（最近 {points.length} 轮）</h2>
      </div>
      <div className={styles.chartWrap}>
        <svg viewBox="0 0 820 190" width="100%" height="190" role="img" aria-label="近期作答正确率走势图">
          {[25, 50, 75, 100].map((pct) => {
            const y = 150 - (pct / 100) * 120;
            return (
              <g key={pct}>
                <line x1="40" y1={y} x2="800" y2={y} stroke="#e2e8f0" strokeDasharray="3 3" />
                <text x="8" y={y + 4} fontSize="11" fill="#64748b">
                  {pct}%
                </text>
              </g>
            );
          })}

          {coords.length > 1 ? (
            <polyline
              fill="none"
              stroke="#1d4ed8"
              strokeWidth="2.5"
              points={coords.map(({ x, y }) => `${x},${y}`).join(" ")}
            />
          ) : null}

          {coords.map(({ pt, x, y }) => (
            <g key={pt.attemptId}>
              <circle cx={x} cy={y} r="5" fill="#1d4ed8" stroke="#ffffff" strokeWidth="2">
                <title>{`${pt.titleZh} (${pt.correct}/${pt.total} · ${pt.accuracy}%)`}</title>
              </circle>
              <text x={x} y={y - 10} textAnchor="middle" fontSize="11" fontWeight="600" fill="#0f172a">
                {pt.accuracy}%
              </text>
              <text x={x} y={175} textAnchor="middle" fontSize="10" fill="#64748b">
                {formatDateShort(pt.completedAt).slice(5)}
              </text>
            </g>
          ))}
        </svg>
      </div>
    </section>
  );
}

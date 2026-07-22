/**
 * Mini sparkline / area chart from OHLC bars (no charting library).
 */

"use client";

export default function StockChart({ bars = [], height = 160 }) {
  if (!bars.length) {
    return (
      <div
        className="flex items-center justify-center text-xs text-muted border border-input-border rounded-xl bg-input-bg/40"
        style={{ height }}
      >
        Chart unavailable
      </div>
    );
  }

  const closes = bars.map((b) => b.close);
  const min = Math.min(...closes);
  const max = Math.max(...closes);
  const pad = (max - min) * 0.08 || 1;
  const lo = min - pad;
  const hi = max + pad;
  const w = 320;
  const h = height;
  const n = closes.length;

  const points = closes.map((c, i) => {
    const x = n === 1 ? w / 2 : (i / (n - 1)) * w;
    const y = h - ((c - lo) / (hi - lo)) * (h - 8) - 4;
    return `${x},${y}`;
  });

  const line = points.join(" ");
  const area = `0,${h} ${line} ${w},${h}`;
  const up = closes[closes.length - 1] >= closes[0];
  const stroke = up ? "#00e676" : "#ff1744";
  const fill = up ? "rgba(0,230,118,0.15)" : "rgba(255,23,68,0.12)";

  return (
    <div className="rounded-xl border border-input-border bg-input-bg/40 p-2 overflow-hidden">
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full" style={{ height }} preserveAspectRatio="none">
        <polygon points={area} fill={fill} />
        <polyline
          points={line}
          fill="none"
          stroke={stroke}
          strokeWidth="2"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      </svg>
      <div className="flex justify-between text-[10px] font-mono text-muted px-1">
        <span>₹{closes[0]?.toLocaleString("en-IN")}</span>
        <span className={up ? "text-accent-green" : "text-accent-red"}>
          ₹{closes[closes.length - 1]?.toLocaleString("en-IN")}
        </span>
      </div>
    </div>
  );
}

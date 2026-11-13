/**
 * Purpose: the live price chart's drawing (2026-11-13, the founder's design "2a" from Claude Design, in its colours):
 *          the YES zone, the grid, the price axis on the right and the times under the line, the line with its fading
 *          area, the target as a dashed line with its tag and words, the price now as a dotted line with its tag (green
 *          when it rose, red when it fell) and a dot that blinks and sends two radar rings at each update (`pulse`), the
 *          bracket from the price to the target with the distance, and on hover the crosshair: both lines, the point,
 *          its price and time and how far it was from the target. Every colour is a `--lc-*` token of price-chart.css.
 *          Draws only; price-chart.tsx measures and moves.
 * Version: 0.1.1 (the radar at each update; 0.1.0, the design "2a")
 * Sprint:  outside the roadmap, 2026-11-13
 */
import type { Point } from "./history";
import { priceLabel, tagDecimals, timeLabel, timeTicks, type Axis, type View } from "./scale";

export type Geo = {
  w: number;
  h: number;
  /** The plot's right edge; the price axis's tags sit right of it. */
  R: number;
  top: number;
  bot: number;
  /** Room left of the axis for the live dot. */
  padR: number;
  view: View;
  axis: Axis;
  decimals: number;
  usd: boolean;
  x: (t: number) => number;
  y: (v: number) => number;
};

type Props = {
  geo: Geo;
  line: readonly Point[];
  target: number;
  above: boolean;
  now: Point | null;
  up: boolean;
  /** Counts the price's updates: a new count draws the dot afresh, so its blink and rings play again. */
  pulse: number;
  hover: { x: number; y: number } | null;
  hoverPoint: Point | null;
  gradient: string;
};

function Tag({ geo, y, text, kind }: { geo: Geo; y: number; text: string; kind: string }) {
  return (
    <g className={`pc-tag ${kind}`}>
      <rect x={geo.R + 1} y={y - 9} width={geo.w - geo.R - 2} height={18} rx={2} />
      <text x={geo.R + 7} y={y + 4}>
        {text}
      </text>
    </g>
  );
}

export function ChartSvg({ geo, line, target, above, now, up, pulse, hover, hoverPoint, gradient }: Props) {
  const { R, top, bot, x, y, axis, view, usd, decimals } = geo;
  // As the design prints them: the axis and its tags bare, "$" only on the bracket and the crosshair's price.
  const tick = (v: number) => priceLabel(v, decimals, false);
  const price = (v: number, dollar = false) => priceLabel(v, tagDecimals(v), dollar && usd);
  const ty = y(target);
  const py = now ? y(now.v) : null;
  const path = line.map((p, k) => `${k ? "L" : "M"}${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`).join(" ");
  const area = line.length > 1 ? `${path} L${x(line[line.length - 1].t).toFixed(1)} ${bot} L${x(line[0].t).toFixed(1)} ${bot} Z` : "";
  const span = view.to - view.from;
  const near = (v: number) => Math.abs(y(v) - ty) < 12 || (py !== null && Math.abs(y(v) - py) < 12);
  const bx = R - geo.padR - 64;
  const gap = now ? target - now.v : 0;
  const pct = now && now.v ? ((gap / now.v) * 100).toFixed(1) : null;
  const words = `TARGET · YES at or ${above ? "above" : "below"}`;
  const wordsY = ty - 6 < top + 10 ? ty + 15 : ty - 6;
  const toGo = (v: number) => {
    const left = above ? target - v : v - target;
    return left <= 0 ? "target reached" : `${price(left)} to go`;
  };
  return (
    <svg className="pc-svg" width={geo.w} height={geo.h} role="presentation">
      <defs>
        <linearGradient id={gradient} x1={0} x2={0} y1={0} y2={1}>
          <stop offset="0" className="pc-fill-top" />
          <stop offset="1" className="pc-fill-end" />
        </linearGradient>
      </defs>
      <rect className="pc-zone" x={0} y={above ? top : ty} width={R} height={Math.max(0, above ? ty - top : bot - ty)} />
      {axis.ticks.map((v) => (
        <line key={`g${v}`} className="pc-grid" x1={0} x2={R} y1={y(v)} y2={y(v)} />
      ))}
      {timeTicks(view).map((t) => (
        <line key={`v${t}`} className="pc-grid" x1={x(t)} x2={x(t)} y1={top} y2={bot} />
      ))}
      <line className="pc-axis" x1={R} x2={R} y1={0} y2={geo.h} />
      <line className="pc-axis" x1={0} x2={R} y1={bot} y2={bot} />
      {axis.ticks.map((v) =>
        near(v) || y(v) < top - 2 || y(v) > bot + 2 ? null : (
          <text key={`t${v}`} className="pc-tick" x={R + 7} y={y(v) + 4}>
            {tick(v)}
          </text>
        ),
      )}
      {timeTicks(view).map((t) => (
        <text key={`l${t}`} className="pc-tick" x={x(t)} y={geo.h - 7} textAnchor="middle">
          {timeLabel(t, span)}
        </text>
      ))}
      {area ? <path d={area} fill={`url(#${gradient})`} /> : null}
      {line.length > 1 ? <path className="pc-line" d={path} /> : null}
      <line className="pc-target" x1={0} x2={R} y1={ty} y2={ty} />
      <text className={hover ? "pc-target-words under" : "pc-target-words"} x={8} y={wordsY}>
        {words}
      </text>
      {now && py !== null ? (
        <>
          <line className={`pc-now ${up ? "up" : "down"}`} x1={0} x2={R} y1={py} y2={py} />
          {Math.abs(ty - py) > 30 ? (
            <g className="pc-bracket">
              <line x1={bx} x2={bx} y1={ty + (py > ty ? 3 : -3)} y2={py + (py > ty ? -3 : 3)} />
              <path d={py > ty ? `M${bx - 4} ${ty + 7} L${bx} ${ty + 2} L${bx + 4} ${ty + 7}` : `M${bx - 4} ${ty - 7} L${bx} ${ty - 2} L${bx + 4} ${ty - 7}`} />
              <line x1={bx - 5} x2={bx + 5} y1={py} y2={py} />
              <rect x={bx - 50} y={(ty + py) / 2 - 11} width={100} height={22} rx={4} />
              <text x={bx} y={(ty + py) / 2 + 4} textAnchor="middle">
                {`${gap >= 0 ? "+" : "−"}${price(Math.abs(gap), true)} · ${pct}%`}
              </text>
            </g>
          ) : null}
          <g key={`pulse${pulse}`} className={`pc-pulse ${up ? "up" : "down"}`}>
            <circle className="pc-ping" cx={x(now.t)} cy={py} r={4} />
            <circle className="pc-ping late" cx={x(now.t)} cy={py} r={4} />
            <circle className="pc-dot" cx={x(now.t)} cy={py} r={4} />
          </g>
        </>
      ) : null}
      <Tag geo={geo} y={ty} text={price(target)} kind="target" />
      {now && py !== null ? <Tag geo={geo} y={py} text={price(now.v)} kind={up ? "up" : "down"} /> : null}
      {hover && hoverPoint ? (
        <g className="pc-cross" pointerEvents="none">
          <line x1={x(hoverPoint.t)} x2={x(hoverPoint.t)} y1={top} y2={bot} />
          <line x1={0} x2={R} y1={hover.y} y2={hover.y} />
          <circle cx={x(hoverPoint.t)} cy={y(hoverPoint.v)} r={3.5} />
          <Tag geo={geo} y={hover.y} text={price(axis.hi - ((hover.y - top) / (bot - top)) * (axis.hi - axis.lo))} kind="cross" />
          <rect className="pc-cross-time" x={Math.max(0, Math.min(R - 110, x(hoverPoint.t) - 55))} y={bot + 3} width={110} height={18} rx={2} />
          <text className="pc-cross-time-text" x={Math.max(55, Math.min(R - 55, x(hoverPoint.t)))} y={bot + 16} textAnchor="middle">
            {timeLabel(hoverPoint.t, span, true)}
          </text>
          <rect className="pc-cross-box" x={6} y={top + 2} width={Math.min(R - 12, 190)} height={20} rx={3} />
          <text className="pc-cross-box-text" x={12} y={top + 16}>
            {`${price(hoverPoint.v, true)}  ·  ${toGo(hoverPoint.v)}`}
          </text>
        </g>
      ) : null}
    </svg>
  );
}

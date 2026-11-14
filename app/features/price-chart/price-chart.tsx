/**
 * Purpose: the live price chart (2026-11-13, Ronaldo: "gráfico de linha em tempo real", zoom "apenas dentro do
 *          gráfico"): measures its box, keeps the view of time, and draws it with chart-svg.tsx. Ctrl (or ⌘) and the
 *          mouse wheel zoom in and out around the pointer inside the chart only, the page neither scrolls nor zooms
 *          then (a trackpad's pinch arrives the same way); a plain wheel scrolls the page as ever. A drag moves a
 *          zoomed view, a double-click or "Reset" shows the whole range again, and with the chart focused, + and −
 *          zoom, the arrows move and 0 resets. The pointer shows the crosshair. `pulse` counts the price's updates:
 *          each one pings the live dot again. `minHeight` lets the phone's slide draw it shorter. Display only, never
 *          money.
 * Version: 0.1.2 (a shorter chart for the phone, 2026-11-14; 0.1.1, the dot pings at each update; 0.1.0, the chart)
 * Sprint:  outside the roadmap, 2026-11-13 and 14
 */
"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import { ChartSvg, type Geo } from "./chart-svg";
import type { Point } from "./history";
import { clampView, decimalsFor, inView, nearest, panView, priceAxis, zoomView, type View } from "./scale";

const AXIS_W = 62;
const PAD_R = 18;

type Props = {
  /** The recorded line with the price now as its tip, oldest first. */
  points: readonly Point[];
  target: number;
  above: boolean;
  usd: boolean;
  label: string;
  hint: string;
  reset: string;
  /** Counts the price's updates; a new count pings the live dot. */
  pulse?: number;
  /** The least height it draws at, in px (the wide slide's 210 unless a phone asks for less). */
  minHeight?: number;
};

export function PriceChart({ points, target, above, usd, label, hint, reset, pulse = 0, minHeight = 210 }: Props) {
  const gradient = `pc${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 480, h: minHeight });
  const [zoom, setZoom] = useState<View | null>(null);
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null);
  const [drag, setDrag] = useState<{ x: number; view: View } | null>(null);

  const first = points[0];
  const last = points[points.length - 1];
  const domain: View | null = first && last ? { from: first.t, to: Math.max(last.t, first.t + 60) } : null;
  const view = domain ? (zoom ? clampView(zoom, domain) : domain) : null;
  const R = size.w - AXIS_W;
  const top = 10;
  const bot = size.h - 24;
  const plot = R - PAD_R;
  const toTime = (px: number) => (view ? view.from + (px / plot) * (view.to - view.from) : 0);
  // The wheel's listener lives outside React's events; it reads the view of the last render from here.
  const latest = useRef({ view, domain, toTime });
  useLayoutEffect(() => {
    latest.current = { view, domain, toTime };
  });

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      const w = Math.round(entry.contentRect.width);
      const h = Math.max(minHeight, Math.round(entry.contentRect.height));
      if (w > AXIS_W + 40) setSize((s) => (s.w === w && s.h === h ? s : { w, h }));
    });
    observer.observe(el);
    // Ctrl and the wheel zoom here and nowhere else: the listener is not passive, so the page does not zoom.
    const wheel = (e: WheelEvent) => {
      const { view: v, domain: d, toTime: at } = latest.current;
      if (!(e.ctrlKey || e.metaKey) || !v || !d) return;
      e.preventDefault();
      const px = e.clientX - el.getBoundingClientRect().left;
      setZoom(zoomView(v, d, Math.exp(Math.max(-1, Math.min(1, e.deltaY * 0.01)) * 0.35), at(px)));
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => {
      observer.disconnect();
      el.removeEventListener("wheel", wheel);
    };
  }, [minHeight]);

  if (!view || !domain) return <div ref={box} className="pc pc-empty" aria-label={label} />;

  const shown = inView(points, view);
  const axis = priceAxis([...shown.map((p) => p.v), target, ...(last ? [last.v] : [])]);
  const geo: Geo = {
    w: size.w,
    h: size.h,
    R,
    top,
    bot,
    padR: PAD_R,
    view,
    axis,
    decimals: decimalsFor(axis.step),
    usd,
    x: (t) => ((t - view.from) / (view.to - view.from || 1)) * plot,
    y: (v) => top + ((bot - top) * (axis.hi - v)) / (axis.hi - axis.lo || 1),
  };
  const before = points[points.length - 2];
  const up = !before || !last || last.v >= before.v;
  const hoverPoint = hover ? nearest(shown, toTime(hover.x)) : null;
  const local = (e: { clientX: number; clientY: number }) => {
    const r = box.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: Math.max(top, Math.min(bot, e.clientY - r.top)) };
  };
  const zoomBy = (factor: number) => setZoom(zoomView(view, domain, factor, (view.from + view.to) / 2));
  const shift = (frac: number) => setZoom(panView(view, domain, frac * (view.to - view.from)));

  return (
    <div
      ref={box}
      className={`pc${drag ? " dragging" : ""}`}
      tabIndex={0}
      role="img"
      aria-label={`${label}. ${hint}`}
      onPointerMove={(e) => {
        const at = local(e);
        if (drag && zoom) setZoom(panView(drag.view, domain, ((drag.x - at.x) / plot) * (view.to - view.from)));
        setHover(at.x <= R ? at : null);
      }}
      onPointerDown={(e) => {
        if (e.button !== 0 || !zoom) return;
        setDrag({ x: local(e).x, view });
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerUp={() => setDrag(null)}
      onPointerLeave={() => setHover(null)}
      onDoubleClick={() => setZoom(null)}
      onKeyDown={(e) => {
        const act: Record<string, () => void> = {
          "+": () => zoomBy(0.7),
          "=": () => zoomBy(0.7),
          "-": () => zoomBy(1 / 0.7),
          "0": () => setZoom(null),
          ArrowLeft: () => shift(-0.15),
          ArrowRight: () => shift(0.15),
        };
        if (act[e.key]) {
          e.preventDefault();
          act[e.key]();
        }
      }}
    >
      <ChartSvg
        geo={geo}
        line={shown}
        target={target}
        above={above}
        now={last ?? null}
        up={up}
        pulse={pulse}
        hover={hover}
        hoverPoint={hoverPoint}
        gradient={gradient}
      />
      {zoom ? (
        <button type="button" className="pc-reset" onClick={() => setZoom(null)} onPointerDown={(e) => e.stopPropagation()}>
          {reset}
        </button>
      ) : (
        <span className="pc-hint" aria-hidden="true">
          {hint}
        </span>
      )}
    </div>
  );
}

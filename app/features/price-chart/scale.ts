/**
 * Purpose: the live price chart's arithmetic, pure (2026-11-13): the price axis in round steps that always holds the
 *          target and the price now, the time axis's ticks and labels in the visitor's own time, the prices as the
 *          axis prints them, and the zoom: a view of the recorded time that Ctrl and the wheel narrow or widen around
 *          the pointer, a drag moves, and that never leaves the recorded span nor gets narrower than 15 minutes.
 * Version: 0.1.0
 * Sprint:  outside the roadmap, 2026-11-13
 */
import type { Point } from "./history";

/** A window of time, Unix seconds. */
export type View = { from: number; to: number };
/** The narrowest view a zoom reaches. */
export const MIN_SPAN = 900;

/** 1, 2 or 5 times a power of ten, giving about `count` steps over `span`. */
export function niceStep(span: number, count = 5): number {
  if (!(span > 0) || !Number.isFinite(span)) return 1;
  const raw = span / count;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const m = raw / pow;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * pow;
}

export type Axis = { lo: number; hi: number; step: number; ticks: number[] };

/** The price axis over `values` (the visible prices, the target and the price now), padded and rounded to steps. */
export function priceAxis(values: readonly number[], count = 5): Axis {
  const finite = values.filter(Number.isFinite);
  let lo = finite.length ? Math.min(...finite) : 0;
  let hi = finite.length ? Math.max(...finite) : 1;
  if (lo === hi) [lo, hi] = [lo - (Math.abs(lo) * 0.01 || 1), hi + (Math.abs(hi) * 0.01 || 1)];
  const pad = (hi - lo) * 0.06;
  const step = niceStep(hi - lo + 2 * pad, count);
  lo = Math.floor((lo - pad) / step) * step;
  hi = Math.ceil((hi + pad) / step) * step;
  const ticks: number[] = [];
  for (let k = 0; lo + k * step <= hi + step * 1e-9; k++) ticks.push(+(lo + k * step).toPrecision(12));
  return { lo, hi, step, ticks };
}

/** The decimals a price needs at `step`: none from 10 up, else at least two. */
export const decimalsFor = (step: number): number =>
  step >= 10 ? 0 : Math.min(10, Math.max(2, Math.ceil(-Math.log10(step) - 1e-9)));

/** The decimals one price shows (a tag, the crosshair, the bracket): none from 10,000, two from 1, 4 digits below. */
export function tagDecimals(v: number): number {
  const a = Math.abs(v);
  if (a >= 10_000) return 0;
  if (a >= 1 || a === 0) return 2;
  return Math.min(10, 3 - Math.floor(Math.log10(a)));
}

/** A price as the axis and the tags print it, "$" for a US$ feed. */
export function priceLabel(v: number, decimals: number, usd: boolean): string {
  const text = Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  return `${v < 0 ? "−" : ""}${usd ? "$" : ""}${text}`;
}

/** `n` evenly placed times inside the view, for the time axis. */
export const timeTicks = (view: View, n = 4): number[] =>
  Array.from({ length: n }, (_, k) => view.from + ((k + 0.5) / n) * (view.to - view.from));

/** A time as the axis prints it: the hour within two days, the date beyond. */
export function timeLabel(t: number, span: number, withHour = false): string {
  const d = new Date(t * 1000);
  const hour = d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false });
  if (span <= 2 * 86_400 && !withHour) return hour;
  const day = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return withHour ? `${day} ${hour}` : day;
}

/** The view kept inside `domain`: a wider one is the whole domain. */
export function clampView(view: View, domain: View): View {
  const span = view.to - view.from;
  if (span >= domain.to - domain.from) return { ...domain };
  const from = Math.max(domain.from, Math.min(view.from, domain.to - span));
  return { from, to: from + span };
}

/** The view zoomed by `factor` (under 1 in, over 1 out) around the time `at`. */
export function zoomView(view: View, domain: View, factor: number, at: number): View {
  const whole = domain.to - domain.from;
  const span = Math.min(whole, Math.max(Math.min(MIN_SPAN, whole), (view.to - view.from) * factor));
  const frac = (at - view.from) / (view.to - view.from || 1);
  const from = at - span * Math.min(1, Math.max(0, frac));
  return clampView({ from, to: from + span }, domain);
}

/** The view moved by `dt` seconds. */
export const panView = (view: View, domain: View, dt: number): View =>
  clampView({ from: view.from + dt, to: view.to + dt }, domain);

/** The points inside the view, with one neighbour on each side so the line reaches its edges. */
export function inView(points: readonly Point[], view: View): Point[] {
  let a = points.findIndex((p) => p.t >= view.from);
  if (a < 0) return points.length ? [points[points.length - 1]] : [];
  let b = a;
  while (b < points.length && points[b].t <= view.to) b++;
  a = Math.max(0, a - 1);
  return points.slice(a, Math.min(points.length, b + 1));
}

/** The point nearest the time `t`, or null without points. */
export function nearest(points: readonly Point[], t: number): Point | null {
  if (!points.length) return null;
  let lo = 0;
  let hi = points.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid].t < t) lo = mid + 1;
    else hi = mid;
  }
  const prev = points[Math.max(0, lo - 1)];
  return Math.abs(prev.t - t) <= Math.abs(points[lo].t - t) ? prev : points[lo];
}

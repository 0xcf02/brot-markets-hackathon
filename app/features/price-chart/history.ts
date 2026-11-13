/**
 * Purpose: a price account's recorded updates for the live price chart (2026-11-13, the home page's price
 *          campaigns): the read API's `/api/v1/feeds/:account/history?range=` (the indexer's feed-history.ts: the
 *          account the program itself reads, every update it recorded, thinned to 400 points), parsed by hand so a
 *          malformed answer draws nothing rather than a wrong line; and the updates the page saw since (the slide's own
 *          reads, home/live-price.ts) appended as the line's live tip when newer than the last recorded update.
 *          Prices become numbers here: display only, never money.
 * Version: 0.1.1 (the tip is every update seen since the last recorded one; 0.1.0, the price read now alone)
 * Sprint:  outside the roadmap, 2026-11-13
 */
export const RANGES = ["24h", "7d", "30d"] as const;
export type Range = (typeof RANGES)[number];
/** Each range's length in seconds, as the indexer counts it. */
export const SPAN: Record<Range, number> = { "24h": 86_400, "7d": 604_800, "30d": 2_592_000 };

/** One point of the line: Unix seconds and the price as a number. */
export type Point = { t: number; v: number };
export type History = { from: number; to: number; points: Point[] };

const RAW = /^-?\d{1,20}$/;

/** The answer for `range`, or null when it is not one the route gives. */
export function parseHistory(body: unknown, range: Range): History | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  if (b.range !== range || typeof b.from !== "number" || typeof b.to !== "number" || !Array.isArray(b.points))
    return null;
  const e = b.exponent;
  if (b.points.length && (typeof e !== "number" || !Number.isInteger(e) || Math.abs(e) > 30)) return null;
  const points: Point[] = [];
  for (const p of b.points as unknown[]) {
    if (!Array.isArray(p) || typeof p[0] !== "number" || typeof p[1] !== "string" || !RAW.test(p[1])) return null;
    const t = p[0];
    if (points.length && t <= points[points.length - 1].t) return null;
    points.push({ t, v: Number(p[1]) * 10 ** (e as number) });
  }
  return { from: b.from, to: b.to, points };
}

/** The recorded updates of `account` over `range` from the read API at `base`, or null when it cannot give them. */
export async function fetchHistory(
  account: string,
  range: Range,
  base: string,
  get: typeof fetch = fetch,
): Promise<History | null> {
  try {
    const url = `${base.replace(/\/+$/, "")}/api/v1/feeds/${account}/history?range=${range}`;
    const answer = await get(url, { signal: AbortSignal.timeout(10_000) });
    return answer.ok ? parseHistory(await answer.json(), range) : null;
  } catch {
    return null;
  }
}

/** The recorded points with the price read now as their tip, when it is newer than the last one. */
export function withLive(points: readonly Point[], live: Point | null): Point[] {
  return withTicks(points, live ? [live] : []);
}

/** The recorded points followed by the updates the page saw after the last of them (oldest first). */
export function withTicks(points: readonly Point[], ticks: readonly Point[]): Point[] {
  const last = points[points.length - 1];
  return [...points, ...(last ? ticks.filter((p) => p.t > last.t) : ticks)];
}

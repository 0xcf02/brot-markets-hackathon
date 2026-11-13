/**
 * Purpose: the live price chart's pure parts (2026-11-13): the history answer read strictly (a malformed or
 *          out-of-order one draws nothing), the price read now as the line's tip only when newer, the price axis that
 *          always holds the target and rounds to steps, the decimals and labels, the zoom that stays inside the
 *          recorded span and no narrower than 15 minutes around the pointer, the pan, the points in view and the one
 *          nearest the pointer; and the slide's countdown as the design writes it. Since 0.2.0, the slide's live price:
 *          each later update by publish time moves it (up, down or flat) and joins the line's tip, an older, repeated
 *          or missing read changes nothing, and the tip keeps only the updates after the last recorded one.
 *          Filter: `bun test tests/ -t "the live price chart"`.
 * Version: 0.2.0 (the live price update by update; 0.1.0, the chart)
 * Sprint:  outside the roadmap, 2026-11-13
 */
import { describe, expect, test } from "bun:test";

import { fetchHistory, parseHistory, withLive, withTicks } from "../../app/features/price-chart/history";
import {
  decimalsFor,
  inView,
  MIN_SPAN,
  nearest,
  panView,
  priceAxis,
  priceLabel,
  tagDecimals,
  zoomView,
} from "../../app/features/price-chart/scale";

/** Imported by a computed path, so the tests' typecheck does not follow it into the site's React code. */
const site = (path: string) => `${import.meta.dir}/../../app/${path}`;
const A = "Stake11111111111111111111111111111111111111";
const answer = (points: unknown[], extra = {}) => ({ range: "7d", from: 0, to: 1000, exponent: -8, points, ...extra });

describe("the live price chart", () => {
  test("the history is read strictly; the price now is its tip only when newer", async () => {
    const h = parseHistory(
      answer([
        [10, "7976000000"],
        [20, "8000000000"],
      ]),
      "7d",
    )!;
    expect(h.points).toEqual([
      { t: 10, v: 79.76 },
      { t: 20, v: 80 },
    ]);
    expect(
      parseHistory(
        answer([
          [20, "1"],
          [10, "2"],
        ]),
        "7d",
      ),
    ).toBeNull();
    expect(parseHistory(answer([[10, "1.5"]]), "7d")).toBeNull();
    expect(parseHistory(answer([[10, "1"]], { exponent: null }), "7d")).toBeNull();
    expect(parseHistory(answer([]), "24h")).toBeNull();
    expect(parseHistory(answer([], { exponent: null }), "7d")!.points).toEqual([]);
    expect(withLive(h.points, { t: 30, v: 81 }).map((p) => p.t)).toEqual([10, 20, 30]);
    expect(withLive(h.points, { t: 20, v: 81 }).map((p) => p.t)).toEqual([10, 20]);
    const asked: string[] = [];
    const get = (async (url: string) => {
      asked.push(url);
      return new Response(JSON.stringify(answer([])));
    }) as unknown as typeof fetch;
    expect(await fetchHistory(A, "7d", "https://api.example/", get)).not.toBeNull();
    expect(asked).toEqual([`https://api.example/api/v1/feeds/${A}/history?range=7d`]);
    const down = (async () => new Response("no", { status: 503 })) as unknown as typeof fetch;
    expect(await fetchHistory(A, "7d", "https://api.example", down)).toBeNull();
  });

  test("the price axis holds the target and the price, in round steps, with the decimals they need", () => {
    const axis = priceAxis([78.4, 81.2, 100]);
    expect(axis.lo).toBeLessThanOrEqual(78.4);
    expect(axis.hi).toBeGreaterThanOrEqual(100);
    expect(axis.ticks[0]).toBe(axis.lo);
    expect(axis.ticks.at(-1)).toBe(axis.hi);
    expect(axis.ticks.every((v, i) => i === 0 || Math.abs(v - axis.ticks[i - 1] - axis.step) < 1e-9)).toBe(true);
    expect([decimalsFor(5), decimalsFor(0.005), decimalsFor(2000)]).toEqual([2, 3, 0]);
    // One price keeps its own digits: 80.40, 85,000, 0.08150.
    expect([tagDecimals(80.4), tagDecimals(85_000), tagDecimals(0.0815), tagDecimals(0)]).toEqual([2, 0, 5, 2]);
    expect([priceLabel(85000, 0, true), priceLabel(0.0815, 4, true), priceLabel(-2.5, 2, false)]).toEqual([
      "$85,000",
      "$0.0815",
      "−2.50",
    ]);
  });

  test("the zoom stays inside the recorded span, no narrower than 15 minutes, around the pointer", () => {
    const domain = { from: 0, to: 86_400 };
    const zoomed = zoomView(domain, domain, 0.5, 21_600);
    expect(zoomed.to - zoomed.from).toBe(43_200);
    expect(zoomed.from).toBe(10_800);
    let deep = domain;
    for (let k = 0; k < 40; k++) deep = zoomView(deep, domain, 0.5, 86_400);
    expect([deep.to - deep.from, deep.to]).toEqual([MIN_SPAN, 86_400]);
    expect(zoomView(zoomed, domain, 10, 0)).toEqual(domain);
    expect(panView(zoomed, domain, -1e9)).toEqual({ from: 0, to: 43_200 });
  });

  test("the points in view keep a neighbour each side; the nearest point to the pointer", () => {
    const points = [0, 10, 20, 30, 40].map((t) => ({ t, v: t }));
    expect(inView(points, { from: 15, to: 25 }).map((p) => p.t)).toEqual([10, 20, 30]);
    expect(inView(points, { from: 50, to: 60 }).map((p) => p.t)).toEqual([40]);
    expect([nearest(points, 14)?.t, nearest(points, 16)?.t, nearest([], 1)]).toEqual([10, 20, null]);
  });

  test("the live price moves only at a later update, and its updates become the line's tip", async () => {
    const { see, NOTHING_YET, MAX_TICKS } = await import(site("features/home/live-price.ts"));
    const at = (t: number, value: bigint) => ({ value, exponent: -8, ifReadNow: "NO" as const, at: t });
    const first = see(NOTHING_YET, at(100, 8_000_000_000n));
    expect([first.move, first.seq, first.ticks]).toEqual([null, 0, [{ t: 100, v: 80 }]]);
    const up = see(first, at(125, 8_010_000_000n));
    expect([up.move, up.seq, up.ticks.map((p: { t: number }) => p.t)]).toEqual(["up", 1, [100, 125]]);
    const down = see(up, at(150, 7_990_000_000n));
    expect([down.move, down.seq, down.reading?.value]).toEqual(["down", 2, 7_990_000_000n]);
    expect(see(down, at(175, 7_990_000_000n)).move).toBe("flat");
    // The page's 30 s read arriving after the slide's own: older or the same update, nothing moves.
    expect(see(down, at(150, 7_990_000_000n))).toBe(down);
    expect(see(down, at(125, 8_010_000_000n))).toBe(down);
    expect(see(down, undefined)).toBe(down);
    expect(see(down, null)).toBe(down);
    expect(see(NOTHING_YET, null).reading).toBeNull();
    let long = first;
    for (let k = 1; k <= MAX_TICKS + 5; k++) long = see(long, at(100 + k * 25, 8_000_000_000n + BigInt(k)));
    expect([long.ticks.length, long.ticks.at(-1)?.t]).toEqual([MAX_TICKS, 100 + (MAX_TICKS + 5) * 25]);
    // The tip: only the updates after the last recorded point; with no record, all of them.
    const recorded = [
      { t: 90, v: 79 },
      { t: 125, v: 80.1 },
    ];
    expect(withTicks(recorded, up.ticks).map((p) => p.t)).toEqual([90, 125]);
    expect(withTicks(recorded, down.ticks).map((p) => p.t)).toEqual([90, 125, 150]);
    expect(withTicks([], down.ticks).map((p) => p.t)).toEqual([100, 125, 150]);
  });

  test("the countdown as the design writes it, and nothing once it passed", async () => {
    const { countdown } = await import(site("features/home/use-ticking.ts"));
    expect(countdown(1_000n + 26n * 86_400n + 40n * 60n + 14n, 1_000n)).toBe("26d 00h 40m 14s");
    expect(countdown(1_000n, 1_000n)).toBeNull();
  });
});

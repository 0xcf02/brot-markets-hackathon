/**
 * Purpose: when the home page's "Open now" carousel may show its next slide by itself (use-carousel-motion.ts,
 *          2026-11-16: a phone's carousel moves too, and a touch rests it): every 5.5 s untouched, 10 s after the
 *          finger leaves, never while it rests on the row, and a lift the browser never reported does not stop the
 *          row for good. Filter: `bun test tests/ -t "carousel motion"`.
 * Version: 0.1.0
 * Sprint:  outside the roadmap, 2026-11-16
 *
 * The hook is imported by a computed path, so the tests' typecheck does not follow it into the site's React.
 */
import { beforeAll, describe, expect, test } from "bun:test";

let waitFor: (now: number, touchedAt: number, pressing: boolean, interval?: number) => number;
let INTERVAL_MS: number;
let QUIET_MS: number;

beforeAll(async () => {
  const motion = await import(`${import.meta.dir}/../../app/features/home/use-carousel-motion.ts`);
  ({ waitFor, INTERVAL_MS, QUIET_MS } = motion);
});

describe("carousel motion", () => {
  test("untouched, a slide every 5.5 s", () => {
    expect([INTERVAL_MS, QUIET_MS]).toEqual([5_500, 10_000]);
    expect(waitFor(50_000, -Infinity, false)).toBe(5_500);
  });

  test("after a touch, the next slide comes 10 s after the finger left, and never sooner than the usual 5.5 s", () => {
    expect(waitFor(1_000, 1_000, false)).toBe(10_000);
    expect(waitFor(4_000, 1_000, false)).toBe(7_000);
    expect(waitFor(8_000, 1_000, false)).toBe(5_500);
    // The armed timer checks again when it fires: a touch since then waits out the rest of the 10 s.
    expect(waitFor(4_000, 1_000, false, 0)).toBe(7_000);
    expect(waitFor(12_000, 1_000, false, 0)).toBe(0);
  });

  test("a finger on the row holds it, but not a lift the browser never reported", () => {
    expect(waitFor(30_000, 1_000, true)).toBe(10_000);
    expect(waitFor(30_000, 1_000, true, 0)).toBe(10_000);
    expect(waitFor(61_000, 1_000, true)).toBe(5_500);
    expect(waitFor(61_000, 1_000, true, 0)).toBe(0);
  });
});

/**
 * Purpose: the showcase reads every page of open campaigns (Sprint 34's review, finding 21), up to its cap: a list
 *          longer than one page is read whole, offsets in steps of the page; the loop stops on a short page or at the
 *          API's total; past the cap it stops and reports how many it read of how many, for the page to say so.
 *          Filter: `bun test tests/ -t "the showcase's pages"`.
 * Version: 0.1.0
 * Sprint:  34 (the review's fix round)
 */
import { describe, expect, test } from "bun:test";

import { readOpen, SHOWCASE_PAGE, SHOWCASE_PAGES } from "../../app/features/showcase/showcase";

/** A read API over `total` open campaigns, recording each query. */
function api(total: number) {
  const asked: { limit: number; offset: number }[] = [];
  const list = async (q: { state: "open"; limit: number; offset: number }) => {
    asked.push({ limit: q.limit, offset: q.offset });
    const ids = Array.from({ length: Math.max(0, Math.min(q.limit, total - q.offset)) }, (_, k) => q.offset + k);
    return { campaigns: ids, total, chain_time: "1700000000" };
  };
  return { list, asked };
}

describe("the showcase's pages", () => {
  test("a list of 250 is read whole in three pages", async () => {
    const a = api(250);
    const got = await readOpen(a.list);
    expect(got.campaigns).toEqual(Array.from({ length: 250 }, (_, k) => k));
    expect(got).toMatchObject({ total: 250, chainTime: "1700000000" });
    expect(a.asked.map((q) => q.offset)).toEqual([0, 100, 200]);
    expect(a.asked.every((q) => q.limit === SHOWCASE_PAGE)).toBe(true);
  });

  test("an exact page count stops at the total; an empty list reads once", async () => {
    const full = api(200);
    expect((await readOpen(full.list)).campaigns.length).toBe(200);
    expect(full.asked.length).toBe(2);
    const empty = api(0);
    expect(await readOpen(empty.list)).toMatchObject({ campaigns: [], total: 0 });
    expect(empty.asked.length).toBe(1);
  });

  test("past the cap it stops, and says how many it read of how many", async () => {
    const a = api(SHOWCASE_PAGE * SHOWCASE_PAGES + 7);
    const got = await readOpen(a.list);
    expect(a.asked.length).toBe(SHOWCASE_PAGES);
    expect(got.campaigns.length).toBe(SHOWCASE_PAGE * SHOWCASE_PAGES);
    expect(got.total).toBe(SHOWCASE_PAGE * SHOWCASE_PAGES + 7);
  });
});

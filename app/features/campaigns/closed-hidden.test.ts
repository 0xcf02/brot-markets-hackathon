/**
 * Purpose: a closed campaign the team unlisted is never shown (founder, 2026-11-13: the first IslandDAO check-in
 *          campaign "must not appear under any hypothesis"): not in the home list, switch or no switch, not as a
 *          page, and not in the list of the address's other openings; the page says nothing about it (`hidden`, not
 *          `none`, so it does not even say that a campaign closed). The unlisting binds an id to one opening time, so
 *          another opening of the same id stays. Checked against the real content/unlisted.json.
 * Version: 0.1.0
 * Sprint:  10 (site: campaign list); 11; the closed campaigns' history
 */
import { describe, expect, test } from "bun:test";

import { loadUnlisted } from "@/features/report/unlisted";
import { settleClosed } from "../campaign-page/closed-pick";
import { arrange, DEFAULT_FILTERS } from "./arrange";
import { closedCards, withoutUnlisted } from "./closed";
import { ISLAND_FIRST, ISLAND_SECOND } from "./closed-fixtures";

const NOW = 1_794_498_410n;
const NONE = new Set<string>();
const unlisted = loadUnlisted();
const again = { ...ISLAND_FIRST, opening: 2, opens_at: "1794400000" }; // the same id, used again later

describe("the real unlisting names the first IslandDAO campaign", () => {
  test("its id and opening time are the first fixture's, and the second is not in the file", () => {
    expect(unlisted.map((u) => [u.id, u.opensAt])).toContainEqual([ISLAND_FIRST.id, ISLAND_FIRST.opens_at]);
    expect(unlisted.some((u) => u.id === ISLAND_SECOND.id)).toBe(false);
  });
});

describe("the home list never holds it", () => {
  const cards = closedCards([ISLAND_SECOND, ISLAND_FIRST], NOW, []);

  test("the closed cards lose the unlisted one and keep the other", () => {
    expect(withoutUnlisted(cards, unlisted).map((c) => c.id)).toEqual([ISLAND_SECOND.id]);
  });

  test("with the 'show unlisted' switch on, in Paid, in Saved and in the search, it is still not there", () => {
    const kept = withoutUnlisted(cards, unlisted);
    for (const f of [
      { state: "paid" as const, showUnlisted: true },
      { state: "all" as const, showUnlisted: true },
      { state: "all" as const, showUnlisted: true, query: "60 check-ins" },
    ]) {
      expect(arrange(kept, { ...DEFAULT_FILTERS, ...f }, NONE).map((c) => c.id)).not.toContain(ISLAND_FIRST.id);
    }
    const saved = new Set(cards.map((c) => c.saveKey ?? c.address));
    const shown = arrange(kept, { ...DEFAULT_FILTERS, state: "saved", showUnlisted: true }, saved);
    expect(shown.map((c) => c.id)).toEqual([ISLAND_SECOND.id]);
  });

  test("the same id used again, with another opening time, is a different campaign and stays", () => {
    const both = closedCards([again, ISLAND_FIRST], NOW, []);
    expect(withoutUnlisted(both, unlisted).map((c) => c.opening)).toEqual([2]);
  });
});

describe("the page never holds it", () => {
  const hiddenAt = ISLAND_FIRST.opens_at;

  test("a link to its opening, or to the id alone, is hidden (not 'none')", () => {
    expect(settleClosed([ISLAND_FIRST], 1, hiddenAt)).toEqual({ status: "hidden" });
    expect(settleClosed([ISLAND_FIRST], null, hiddenAt)).toEqual({ status: "hidden" });
  });

  test("another opening of the id is shown, and the hidden one is not in the list of the others", () => {
    const done = settleClosed([again, ISLAND_FIRST], null, hiddenAt);
    expect(done).toMatchObject({ status: "found", item: { opening: 2 } });
    if (done.status === "found") expect(done.all.map((i) => i.opening)).toEqual([2]);
    expect(settleClosed([again, ISLAND_FIRST], 1, hiddenAt)).toEqual({ status: "hidden" });
  });

  test("without an unlisting nothing changes, and an unknown opening is none", () => {
    expect(settleClosed([ISLAND_SECOND], null, null)).toMatchObject({
      status: "found",
      item: { id: ISLAND_SECOND.id },
    });
    expect(settleClosed([ISLAND_SECOND], 7, null)).toEqual({ status: "none" });
    expect(settleClosed([], null, hiddenAt)).toEqual({ status: "none" });
  });
});

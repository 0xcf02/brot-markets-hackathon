/**
 * Purpose: Q4's pure logic without a browser: the filters read from and written to the address and applied to cards,
 *          the calendar's month grid and a card moved to another day with its time kept, "My cards" grouped by due
 *          date, a search passage cut into highlighted pieces, the List view's sort, and the keyboard map.
 * Version: 0.1.0
 * Sprint:  Brioche Q4, 2026-11-02
 */
import { describe, expect, test } from "bun:test";

import { byDay, dayAfter, dayKey, monthGrid, onDay, shiftMonth, weekOf } from "./calendar-logic";
import { filtersOf, folded, passes, queryWith, viewOf } from "./filters";
import { keyAction, neighbour } from "./keys";
import { grouped, pieces } from "./mine-logic";
import { nextSort, sortCards } from "./table-logic";
import type { CardFront } from "./types";

const ANA = "AnaWallet";
const BIA = "BiaWallet";
const MEMBERS = [
  { wallet: ANA, role: "CEO" },
  { wallet: BIA, role: "CTO" },
];
const LABEL = "0f8c2a3e-5b6d-4e7f-8a9b-0c1d2e3f4a5b";
const NOW = new Date(2026, 10, 4, 10, 0).getTime(); // a Wednesday, 10:00 local

const card = (over: Partial<CardFront>): CardFront => ({
  id: `c${over.shortId ?? 1}`, shortId: 1, boardId: "b", listId: "l1", position: "a", title: "Card", hasDescription: false,
  startAt: null, dueAt: null, doneAt: null, people: [], labels: [], createdBy: ANA, updatedBy: ANA, updatedAt: 0,
  version: 1, isTemplate: false, cover: null, items: 0, itemsDone: 0, commentCount: 0, fileCount: 0, ...over,
});

describe("filters in the address", () => {
  test("read, checked and written back, keeping the open card", () => {
    const p = new URLSearchParams(`view=list&who=CTO,CEO,CTO&due=late&q=%20deck%20&label=${LABEL}&card=x`);
    expect(viewOf(p)).toBe("list");
    const f = filtersOf(p);
    expect(f).toEqual({ who: ["CTO", "CEO"], label: LABEL, due: "late", q: "deck" });
    expect(queryWith(p, "list", f)).toBe(`?view=list&who=CTO%2CCEO&label=${LABEL}&due=late&q=deck&card=x`);
    expect(filtersOf(new URLSearchParams("due=soon&label=nope"))).toEqual({ who: [], label: null, due: null, q: "" });
    expect(viewOf(new URLSearchParams("view=gantt"))).toBe("board");
    expect(queryWith(new URLSearchParams(), "board", filtersOf(new URLSearchParams()))).toBe("");
  });

  test("a card passes the people, label, due and words asked for", () => {
    const c = card({ shortId: 12, title: "Deck da captação", people: [BIA], labels: [LABEL], dueAt: NOW - 3_600_000 });
    const f = (q: string) => passes(c, filtersOf(new URLSearchParams(q)), MEMBERS, NOW);
    expect([f("who=cto"), f("who=CEO"), f(`label=${LABEL}`), f("due=late"), f("due=today"), f("due=week")]).toEqual([
      true, false, true, true, true, false,
    ]);
    expect([f("q=captacao deck"), f("q=rodada"), f("q=%2312"), f("q=12"), f("q=%2313"), f("due=none")]).toEqual([
      true, false, true, true, false, false,
    ]);
    expect(folded("CAPTAÇÃO")).toBe("captacao");
  });
});

describe("the calendar", () => {
  test("a month in Monday-first weeks, today marked", () => {
    const weeks = monthGrid(2026, 10, NOW);
    expect(weeks[0][0].key).toBe("2026-10-26");
    expect(weeks.at(-1)?.at(-1)?.key).toBe("2026-12-06");
    expect(weeks.flat().filter((d) => d.inMonth)).toHaveLength(30);
    expect(weeks.flat().find((d) => d.today)?.key).toBe("2026-11-04");
    expect(weekOf(NOW, NOW).map((d) => d.key)).toEqual(["2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06", "2026-11-07", "2026-11-08"]);
    expect(shiftMonth(2026, 11, 1)).toEqual({ year: 2027, month: 0 });
  });

  test("a card moved to another day keeps its time; a dateless one gets 18:00", () => {
    const due = new Date(2026, 10, 4, 15, 30).getTime();
    const day = new Date(2026, 10, 20).getTime();
    expect(new Date(onDay(due, day)).toString()).toBe(new Date(2026, 10, 20, 15, 30).toString());
    expect(new Date(onDay(null, day)).getHours()).toBe(18);
    expect(dayKey(dayAfter(due, 7))).toBe("2026-11-11");
    const grouped = byDay([card({ dueAt: due }), card({ shortId: 2 }), card({ shortId: 3, dueAt: due - 1000 })]);
    expect([...grouped.keys()].sort()).toEqual(["", "2026-11-04"]);
    expect(grouped.get("2026-11-04")?.map((c) => c.shortId)).toEqual([3, 1]);
  });
});

describe("my cards and the search passage", () => {
  test("grouped Late, Today, This week, Later, No due date, Done", () => {
    const h = 3_600_000;
    const rows = [NOW - h, NOW + h, NOW + 3 * 24 * h, NOW + 30 * 24 * h, null].map((dueAt) => ({ dueAt, doneAt: null }));
    const g = grouped([...rows, { dueAt: NOW, doneAt: NOW - h }], NOW);
    expect([g.late, g.today, g.week, g.later, g.none, g.done].map((x) => x.length)).toEqual([1, 1, 1, 1, 1, 1]);
  });

  test("the passage in pieces, bad marks ignored", () => {
    expect(pieces("a Captação b", [[2, 10]])).toEqual([
      { text: "a ", hit: false },
      { text: "Captação", hit: true },
      { text: " b", hit: false },
    ]);
    expect(pieces("abc", [[2, 9], [1, 0]])).toEqual([{ text: "abc", hit: false }]);
  });
});

describe("the List view's sort and the keyboard", () => {
  test("sorted by a heading, empty values last, either way", () => {
    const cs = [card({ shortId: 1, dueAt: 30 }), card({ shortId: 2 }), card({ shortId: 3, dueAt: 10 })];
    const ctx = { listOrder: ["l1"], members: MEMBERS, labelNames: new Map() };
    expect(sortCards(cs, { key: "due", dir: 1 }, ctx).map((c) => c.shortId)).toEqual([3, 1, 2]);
    expect(sortCards(cs, { key: "due", dir: -1 }, ctx).map((c) => c.shortId)).toEqual([1, 3, 2]);
    expect(nextSort({ key: "due", dir: 1 }, "due")).toEqual({ key: "due", dir: -1 });
    expect(nextSort({ key: "due", dir: 1 }, "updated")).toEqual({ key: "updated", dir: -1 });
  });

  test("keys act only outside fields and without Ctrl or Command; arrows find the next card", () => {
    const k = (key: string, typing = false, ctrl = false) => keyAction({ key, typing, ctrl, meta: false, alt: false });
    expect([k("n"), k("N"), k("/"), k("?"), k("2"), k("4"), k("x")]).toEqual(["new", "new", "search", "help", { view: "list" }, "mine", null]);
    expect([k("n", true), k("n", false, true), k("Escape", true)]).toEqual([null, null, "close"]);
    const cols = [["a", "b"], [], ["c"]];
    expect([neighbour(cols, "a", "down"), neighbour(cols, "b", "right"), neighbour(cols, "c", "left"), neighbour(cols, "a", "up")]).toEqual([
      "b", "c", "a", null,
    ]);
  });
});

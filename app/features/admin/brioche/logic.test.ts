/**
 * Purpose: the board's pure logic without a browser: the columns in the service's order, a card moved within and across
 *          lists (with the neighbour sent as `afterId`, and a drop on its own place seen as no change), a list moved, a
 *          card's due state, a change applied locally, which changes count as text, the short marks, the datetime-local
 *          round trip and the toggled sets.
 * Version: 0.1.0
 * Sprint:  Brioche Q1, 2026-11-01
 */
import { describe, expect, test } from "bun:test";

import {
  applyPatch,
  dueState,
  fromLocalInput,
  isTextPatch,
  listOfCard,
  markOf,
  moveInOrder,
  moveListInOrder,
  orderOf,
  toggled,
  toLocalInput,
} from "./logic";
import type { BoardView, CardFront } from "./types";

const card = (id: string, listId: string, position: string): CardFront =>
  ({ id, listId, position, title: id, dueAt: null, doneAt: null, people: [], labels: [] }) as unknown as CardFront;

const VIEW = {
  board: {},
  labels: [],
  lists: [
    { id: "L2", position: "b" },
    { id: "L1", position: "a" },
  ],
  cards: [
    card("c3", "L1", "c"),
    card("c1", "L1", "a"),
    card("c2", "L1", "b"),
    card("d1", "L2", "a"),
    card("x", "gone", "a"),
  ],
} as unknown as BoardView;

describe("orderOf and moves", () => {
  test("lists and cards come in the service's order; a card of an unknown list is left out", () => {
    const o = orderOf(VIEW);
    expect(o.lists).toEqual(["L1", "L2"]);
    expect(o.cards).toEqual({ L1: ["c1", "c2", "c3"], L2: ["d1"] });
    expect(listOfCard(o, "d1")).toBe("L2");
    expect(listOfCard(o, "x")).toBeNull();
  });

  test("a move within a list names the card it now follows", () => {
    const m = moveInOrder(orderOf(VIEW), "c3", "L1", 0);
    expect(m.order.cards.L1).toEqual(["c3", "c1", "c2"]);
    expect(m.afterId).toBeNull();
    expect(m.changed).toBe(true);
    const down = moveInOrder(orderOf(VIEW), "c1", "L1", 2);
    expect(down.order.cards.L1).toEqual(["c2", "c3", "c1"]);
    expect(down.afterId).toBe("c3");
  });

  test("a move across lists, clamped to the end, and a drop on its own place", () => {
    const m = moveInOrder(orderOf(VIEW), "c2", "L2", 99);
    expect(m.order.cards).toEqual({ L1: ["c1", "c3"], L2: ["d1", "c2"] });
    expect(m.afterId).toBe("d1");
    expect(moveInOrder(orderOf(VIEW), "c2", "L1", 1).changed).toBe(false);
    expect(moveInOrder(orderOf(VIEW), "nope", "L1", 0).changed).toBe(false);
  });

  test("a list moved first or last", () => {
    expect(moveListInOrder(orderOf(VIEW), "L2", 0)).toMatchObject({ order: { lists: ["L2", "L1"] }, afterId: null });
    expect(moveListInOrder(orderOf(VIEW), "L1", 5)).toMatchObject({ order: { lists: ["L2", "L1"] }, afterId: "L2" });
  });
});

describe("cards", () => {
  const now = new Date(2026, 10, 1, 9, 0).getTime();

  test("due states: none, done, late, today, soon, later", () => {
    const at = (dueAt: number | null, doneAt: number | null = null) => dueState({ dueAt, doneAt }, now);
    expect(at(null)).toBeNull();
    expect(at(now - 1, now)).toBe("done");
    expect(at(now - 1)).toBe("late");
    expect(at(new Date(2026, 10, 1, 22, 0).getTime())).toBe("today");
    expect(at(now + 30 * 3_600_000)).toBe("soon");
    expect(at(now + 72 * 3_600_000)).toBe("later");
  });

  test("a change applied locally, done keeping its first time", () => {
    const c = card("c1", "L1", "a");
    const next = applyPatch(c, { title: "New", description: "  ", done: true, people: ["w"] }, now);
    expect(next).toMatchObject({ title: "New", hasDescription: false, doneAt: now, people: ["w"] });
    expect(applyPatch({ ...c, doneAt: 5 }, { done: true }, now).doneAt).toBe(5);
    expect(applyPatch({ ...c, doneAt: 5 }, { done: false }, now).doneAt).toBeNull();
    expect(c.title).toBe("c1");
  });

  test("text changes, marks, dates and sets", () => {
    expect(isTextPatch({ title: "x" })).toBe(true);
    expect(isTextPatch({ description: "" })).toBe(true);
    expect(isTextPatch({ done: true, labels: [] })).toBe(false);
    expect(markOf("CTO")).toBe("CT");
    expect(markOf("Head Baker · CEO")).toBe("HB");
    expect(markOf("pretzel:abc")).toBe("AI");
    const ms = new Date(2026, 10, 10, 15, 30).getTime();
    expect(toLocalInput(ms)).toBe("2026-11-10T15:30");
    expect(fromLocalInput(toLocalInput(ms))).toBe(ms);
    expect(toLocalInput(null)).toBe("");
    expect(fromLocalInput("")).toBeNull();
    expect(fromLocalInput("nonsense")).toBeNull();
    expect(toggled(["a", "b"], "a")).toEqual(["b"]);
    expect(toggled(["a"], "b")).toEqual(["a", "b"]);
  });
});

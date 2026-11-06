/**
 * Purpose: the form's pure parts: a line wrapped to two rows with "…" when it runs over; the typed figures read with
 *          thousands separators and refused otherwise, the first wrong field named, the lists one line per item (one
 *          to three); the lenient preview never failing; and the week the form opens with (this Monday's saved one,
 *          else the next number carrying the typed figures and taking the chain's fresh ones).
 * Version: 0.1.0
 * Sprint:  the build log (outside the roadmap; asked by Lucas on 2026-11-06)
 */
import { describe, expect, test } from "bun:test";

import { draftOf } from "./draft";
import { checked, fieldOfPath, formOf, forPreview } from "./form-state";
import { mondayOf, type StoredWeek } from "./schemas";
import { wrap } from "./wrap";

const chars = (s: string) => s.length;

const SAVED: StoredWeek = {
  week: 3,
  starts: "2026-11-02",
  bakers: 300,
  campaigns: 27,
  partners: { talking: 11, confirmed: 3 },
  community: { discord: 900, x: 400, waitlist: 700 },
  bugsFixed: 6,
  releases: ["New campaign page"],
  bugs: ["Wallet reconnect"],
  savedAt: "2026-11-06T18:00:00.000Z",
  savedBy: "CTO",
};

describe("wrap", () => {
  test("a short line stays one row", () => {
    expect(wrap(chars, "Wallet verify", 20)).toEqual(["Wallet verify"]);
  });
  test("a long one breaks at a word, and the second row ends in … when cut", () => {
    expect(wrap(chars, "one two three", 9)).toEqual(["one two", "three"]);
    expect(wrap(chars, "one two three four", 9)).toEqual(["one two", "three fo…"]);
  });
  test("a single word longer than the row is cut", () => {
    expect(wrap(chars, "abcdefghijkl", 5)).toEqual(["abcd…"]);
  });
});

describe("the form", () => {
  test("round trip: a saved week, back as a form, checks as itself", () => {
    const { savedAt: _a, savedBy: _b, ...week } = SAVED;
    expect(checked(formOf(week))).toEqual({ ok: true, week });
  });

  test("thousands separators are read; anything else is refused with its field", () => {
    const form = { ...formOf(SAVED), discord: "1,240", waitlist: "2.050" };
    const ok = checked(form);
    expect(ok.ok && ok.week.community).toEqual({ discord: 1240, x: 400, waitlist: 2050 });
    expect(checked({ ...form, talking: "about ten" })).toMatchObject({ ok: false, field: "partners.talking" });
    expect(checked({ ...form, bugsFixed: "-2" })).toMatchObject({ ok: false, field: "bugsFixed" });
  });

  test("the lists take one to three lines, each short", () => {
    const form = formOf(SAVED);
    expect(checked({ ...form, releases: "\n  \n" })).toMatchObject({ ok: false, field: "releases" });
    expect(checked({ ...form, bugs: "a\nb\nc\nd" })).toMatchObject({ ok: false, field: "bugs" });
    expect(checked({ ...form, bugs: "y".repeat(49) })).toMatchObject({ ok: false, field: "bugs.0" });
    expect(fieldOfPath("bugs.0")).toBe("bugs");
    expect(fieldOfPath("partners.talking")).toBe("talking");
  });

  test("the preview draws whatever is typed", () => {
    const p = forPreview({ ...formOf(SAVED), week: "", bakers: "lots", starts: "", bugs: "a\nb\nc\nd" });
    expect(p).toMatchObject({ week: 1, bakers: 0, bugs: ["a", "b", "c"] });
    expect(p.starts).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("the week the form opens with", () => {
  test("Mondays in UTC", () => {
    expect(mondayOf(Date.parse("2026-11-06T23:59:00Z"))).toBe("2026-11-02");
    expect(mondayOf(Date.parse("2026-11-08T12:00:00Z"))).toBe("2026-11-02");
    expect(mondayOf(Date.parse("2026-11-09T00:00:00Z"))).toBe("2026-11-09");
  });

  test("this Monday's saved week, as saved", () => {
    expect(draftOf([SAVED], "2026-11-02", { bakers: 999, campaigns: 99 })).toMatchObject({ week: 3, bakers: 300 });
  });

  test("a new week: the next number, the chain's figures, the typed ones carried, the lists empty", () => {
    expect(draftOf([SAVED], "2026-11-09", { bakers: 340, campaigns: 31 })).toEqual({
      week: 4,
      starts: "2026-11-09",
      bakers: 340,
      campaigns: 31,
      partners: SAVED.partners,
      community: SAVED.community,
      bugsFixed: 0,
      releases: [],
      bugs: [],
    });
    expect(draftOf([SAVED], "2026-11-09", null)).toMatchObject({ bakers: 300, campaigns: 27 });
    expect(draftOf([], "2026-11-02", null)).toMatchObject({ week: 1, bakers: 0 });
  });
});

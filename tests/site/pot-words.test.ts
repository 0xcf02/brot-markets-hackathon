/**
 * Purpose: no forbidden word anywhere in a pot's copy, and no line names Brot as the cause of a void (Sprint 50; the words
 *          Ronaldo bars: "market", "bet", "devnet", "long", "short", "odds", "race", "over/under", "dead heat"). Needs no binary.
 *          Filter: `bun test tests/ -t "a pot's words"`.
 * Version: 0.1.0
 * Sprint:  50 (lane qw)
 */
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";

import { POT_COPY } from "../../app/features/pot/copy";

describe("a pot's words", () => {
  test("no forbidden word anywhere in the copy, and no line names Brot as the cause of a void", () => {
    const words = /\b(market|markets|bet|bets|devnet|long|short|odds|race|over\/under|dead heat)\b/i;
    const texts: string[] = [];
    const walk = (v: unknown) => {
      if (typeof v === "string") texts.push(v);
      else if (typeof v === "function") {
        for (const sample of [
          () => (v as (...a: unknown[]) => unknown)("X", "Y", 1, true),
          () => (v as (...a: unknown[]) => unknown)(R.VoidReason.MissedWindow),
        ])
          try {
            const out = sample();
            if (typeof out === "string") texts.push(out);
          } catch {
            // a template that wants other arguments is covered where it is used
          }
      } else if (v && typeof v === "object") Object.values(v).forEach(walk);
    };
    walk(POT_COPY);
    expect(texts.length).toBeGreaterThan(30);
    for (const text of texts) expect([text, words.test(text)]).toEqual([text, false]);
    for (const reason of [R.VoidReason.MissedWindow, R.VoidReason.StaleFeed, R.VoidReason.TeamHouseFailure])
      expect(POT_COPY.voided(reason)).not.toMatch(/Brot/);
  });
});

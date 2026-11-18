/**
 * Purpose: the site's kinds since Sprint 44 (QUESTION-FORMATS-SPEC 1.0.2 sections 3.3 and 7.10): `KIND_OF` names every
 *          `ReaderKind`, kinds 9 to 19 by code name, which `kindOf` refuses and `shownKind` hides while their switch is
 *          off; kind 6, the retired check-in mirror, still renders as `checkins`, and the creation box opens it no more:
 *          no template, no words, no account check, no refusal of its own.
 * Version: 0.1.0
 * Sprint:  44 (lane qw)
 */
import { describe, expect, test } from "bun:test";
import { ReaderKind } from "@brot/sdk/read";

import { kindOf, KIND_OF } from "../../app/features/campaign-page/proof";
import { QUESTION_KIND_OF, shownKind } from "../../app/features/campaign-page/kind-names";
import { KIND_WORDS, PREVIEW, SLOTS, WHAT } from "../../app/features/open-campaign/copy";
import { REFUSALS } from "../../app/features/open-campaign/copy-refusals";
import { TEMPLATES } from "../../app/features/open-campaign/kinds";

const kinds = Object.values(ReaderKind).filter((k): k is ReaderKind => typeof k === "number");

describe("the site's kinds since Sprint 44", () => {
  test("KIND_OF names every kind; kindOf renders 0 to 8 and refuses 9 to 19", () => {
    expect(
      Object.keys(KIND_OF)
        .map(Number)
        .sort((a, b) => a - b),
    ).toEqual(kinds);
    expect(kinds.filter((k) => k <= 8).map(kindOf)).toEqual([
      "price",
      "burn",
      "lock",
      "pool",
      "stake",
      "curve",
      "checkins",
      "average",
      "close",
    ]);
    for (const kind of kinds.filter((k) => k >= 9)) expect(() => kindOf(kind)).toThrow("does not render");
    expect(Object.keys(QUESTION_KIND_OF)).toHaveLength(11);
  });

  test("a new kind's name stays hidden while its switch is off", () => {
    expect(shownKind(ReaderKind.ClockAtLeast, 0b1_1111_1111)).toBeNull();
    expect(shownKind(ReaderKind.ClockAtLeast, 1 << 9)).toBe("clock");
    expect(shownKind(ReaderKind.CakeAnswer, (1 << 20) - 1)).toBe("cake");
  });

  test("the creation box opens no check-in campaign: no template, word, help or refusal of the retired kind", () => {
    expect(TEMPLATES.map((t) => t.kind)).not.toContain("checkins" as never);
    expect(TEMPLATES.map((t) => t.readerKind)).not.toContain(ReaderKind.CheckinMirror);
    for (const table of [WHAT.kindLong, KIND_WORDS, SLOTS.target, SLOTS.targetHelp, PREVIEW.othersCanPush])
      expect(Object.keys(table)).not.toContain("checkins");
    for (const name of ["MirrorAuthorityMismatch", "MirrorStale", "DeadlineNotDayEnd"])
      expect(name in REFUSALS).toBe(false);
  });
});

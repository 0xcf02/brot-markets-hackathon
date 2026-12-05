/**
 * Purpose: the site's kinds since Sprint 44 (QUESTION-FORMATS-SPEC 1.0.2 sections 3.3 and 7.10): `KIND_OF` names every
 *          `ReaderKind`; kinds 9 and 10 render as `clock` and `stake-share` since Sprint 46 and the creation box offers
 *          neither; kinds 11 to 19 by code name, which `kindOf` refuses (no page renders them before their sprints);
 *          kind 6, the retired check-in mirror, still renders as `checkins`, and the creation box opens it no more: no
 *          template, no words, no account check, no refusal of its own. The site's cluster comes from the SDK's mapper.
 * Version: 0.3.0 (Sprint 46: kinds 9 and 10 rendered; 0.2.0, the fix round: `shownKind` gone; the site's cluster)
 * Sprint:  44 (lane qw); 46
 */
import { describe, expect, test } from "bun:test";
import { clusterFromName, ReaderKind } from "@brot/sdk/read";

import { kindOf, KIND_OF } from "../../app/features/campaign-page/proof";
import { QUESTION_KIND_OF } from "../../app/features/campaign-page/kind-names";
import { KIND_WORDS, PREVIEW, SLOTS, WHAT } from "../../app/features/open-campaign/copy";
import { REFUSALS } from "../../app/features/open-campaign/copy-refusals";
import { openKindOf } from "../../app/features/open-campaign/kind-name";
import { TEMPLATES } from "../../app/features/open-campaign/kinds";
import { FEED_CLUSTER } from "../../app/features/open-campaign/reads";
import { clusterOf } from "../../app/features/admin/ops/roles";
import { SITE_CLUSTER } from "../../app/lib/config";

const kinds = Object.values(ReaderKind).filter((k): k is ReaderKind => typeof k === "number");

describe("the site's kinds since Sprint 44", () => {
  test("KIND_OF names every kind; kindOf renders 0 to 10 and refuses 11 to 19", () => {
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
    // Sprint 46: kinds 9 and 10 have their readers and their pages; the creation box offers neither.
    expect([kindOf(ReaderKind.ClockAtLeast), kindOf(ReaderKind.StakeShareAtLeast)]).toEqual(["clock", "stake-share"]);
    for (const kind of [ReaderKind.ClockAtLeast, ReaderKind.StakeShareAtLeast])
      expect(() => openKindOf(kind)).toThrow("the creation box opens no");
    expect(TEMPLATES.some((t) => t.readerKind === 9 || t.readerKind === 10)).toBe(false);
    // Sprint 47: kind 19 has its reader and its page (`cake`); the creation box does not offer it.
    expect(kindOf(ReaderKind.CakeAnswer)).toBe("cake");
    expect(() => openKindOf(ReaderKind.CakeAnswer)).toThrow("the creation box opens no");
    // Sprint 55: kinds 11 to 15, 17 and 18 have pages; kind 16 (a closed reader) alone is refused.
    for (const kind of kinds.filter((k) => k >= 11 && k <= 18 && k !== 16)) expect(() => kindOf(kind)).not.toThrow();
    expect(() => kindOf(16)).toThrow("does not render");
    expect(Object.keys(QUESTION_KIND_OF)).toHaveLength(8);
  });

  test("the site's cluster: the SDK's one mapper, devnet when unset; the admin tool and the creation box read it", () => {
    expect(SITE_CLUSTER).toBe(clusterFromName(process.env.NEXT_PUBLIC_CLUSTER));
    expect([clusterOf(undefined), clusterOf("mainnet-beta"), clusterOf("devnet")]).toEqual([
      "devnet",
      "mainnet",
      "devnet",
    ]);
    expect(() => clusterOf("testnet")).toThrow("unknown cluster");
    expect(FEED_CLUSTER).toBe(SITE_CLUSTER);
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

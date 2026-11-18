/**
 * Purpose: the review window of 2026-11-17 in the SDK (V5-PROGRAM-SPEC 1.0.13 section 5.4 [FD 2026-11-17]), a
 *          configuration change with no program change: the default schedule both initialization files hold has its
 *          two review bounds at 43,200 s and nothing else moved from 2026-10-25's; `reviewWindowSecs` gives 43,200 s at
 *          15 minutes, an hour, a day and 90 days; and an opening's preview (`validateOpenCampaign`) and the campaign
 *          the program then stores in LiteSVM agree on it. Filter: `bun test tests/ -t "review window of 2026-11-17"`.
 * Version: 0.1.0
 * Sprint:  the review window of 2026-11-17
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { DEFAULT_SCHEDULE, reviewWindowSecs } from "@brot/sdk/read";

import { DEFAULT_SCHEDULE as KIT_SCHEDULE, readCampaign } from "../brot/flows";
import * as I from "../brot/instructions";
import { openArgs, openingWorld } from "../brot/opening";
import * as P from "../brot/program";
import { expectOk, now, send } from "../brot/setup";
import { sdkVerdict } from "./open-parity";

const TWELVE_HOURS = 43_200;
const MINUTE = 60n;
/** The durations the decision names: 15 minutes, an hour, a day and 90 days. */
const DURATIONS = [15n * MINUTE, P.HOUR, P.DAY, 90n * P.DAY];
/** The schedule of 2026-10-25, which the devnet config still holds until the admin's change. */
const BEFORE = { ...DEFAULT_SCHEDULE, reviewMinSecs: 5_400, reviewMaxSecs: 21_600 };
const root = `${import.meta.dir}/../..`;

describe("review window of 2026-11-17", () => {
  test("the default schedule is both initialization files', and only its two review bounds moved", () => {
    expect([DEFAULT_SCHEDULE.reviewMinSecs, DEFAULT_SCHEDULE.reviewMaxSecs]).toEqual([TWELVE_HOURS, TWELVE_HOURS]);
    for (const file of ["deploy/devnet/init-params.json", "deploy/mainnet/init-params.mainnet.json"]) {
      const schedule = JSON.parse(readFileSync(`${root}/${file}`, "utf8")).schedule;
      const read = Object.fromEntries(Object.keys(DEFAULT_SCHEDULE).map((name) => [name, schedule[name]]));
      expect([file, read]).toEqual([file, { ...DEFAULT_SCHEDULE }]);
      expect([file, schedule.contestStage1Secs, schedule.contestStage2Secs]).toEqual([file, 86_400, 172_800]);
    }
    const moved = Object.keys(DEFAULT_SCHEDULE).filter(
      (name) => DEFAULT_SCHEDULE[name as keyof typeof BEFORE] !== BEFORE[name as keyof typeof BEFORE],
    );
    expect(moved).toEqual(["reviewMinSecs", "reviewMaxSecs"]);
    // The test kit's copy and its window constant say the same.
    expect([KIT_SCHEDULE.review_min_secs, KIT_SCHEDULE.review_max_secs]).toEqual([TWELVE_HOURS, TWELVE_HOURS]);
    expect(P.REVIEW_WINDOW_SECONDS).toBe(BigInt(TWELVE_HOURS));
  });

  test("reviewWindowSecs: 43,200 s at 15 minutes, an hour, a day and 90 days; the old bounds still scale", () => {
    const opensAt = 1_800_000_000n;
    expect(DURATIONS.map((d) => reviewWindowSecs(opensAt, opensAt + d, DEFAULT_SCHEDULE))).toEqual(
      DURATIONS.map(() => TWELVE_HOURS),
    );
    expect(DURATIONS.map((d) => reviewWindowSecs(opensAt, opensAt + d, BEFORE))).toEqual([
      5_400, 21_600, 21_600, 21_600,
    ]);
  });

  test("an opening's preview and the campaign the program stores agree: 43,200 s at each duration", async () => {
    const w = await openingWorld();
    for (const duration of DURATIONS) {
      const args = openArgs(w, { deadlineAt: now(w.client) + duration });
      const verdict = await sdkVerdict(w, w.creator, args);
      expect([duration, verdict.ok && verdict.reviewWindowSecs]).toEqual([duration, TWELVE_HOURS]);
      expectOk(await send(w, [await I.openCampaignIx(w.creator, args)]));
      const stored = readCampaign(w, await P.campaignPda(args.id));
      expect([duration, stored.review_window_secs, stored.contest_stage1_secs]).toEqual([
        duration,
        TWELVE_HOURS,
        86_400,
      ]);
    }
  });
});

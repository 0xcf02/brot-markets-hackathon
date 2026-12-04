/**
 * Purpose: the HOUSE's campaigns on a DBC curve (kinds 5 and 14), SOL and USDC, on the captured MAINNET pool `dbc-pool-stage0` and config
 *          `dbc-config-85sol` written at their own addresses (the program is not on an offline surfnet), the config passed as the opening's
 *          extra account. `24` kind 5, "the curve graduates by the deadline" (its target is the config's 85 SOL threshold), `35` kind 14,
 *          "the curve graduates within three days of its launch" (the pool's activation point EDITED to ten minutes ago and the
 *          config's activation type to a timestamp: a time-launched curve, the deadline the window's end to the second). Both are
 *          YES at once when the stamp is written (stage 1, `finish_curve_timestamp`) after the joins and before the deadline.
 * Version: 0.1.0
 * Sprint:  56 (lane qp, fix round)
 */
import { ReaderKind, SubjectSource } from "@brot/sdk/read";

import { putFixture } from "./pools";
import { yes } from "./q-kinds";
import type { Scenario } from "./scenarios";
import { nowOf } from "./world";

const AT = { raised: 240, activation: 296, stage: 308, stamp: 344, activationType: 234 };
const THRESHOLD = 85n * 1_000_000_000n;
const WINDOW = 3n * 86_400n;
const onGrid = (at: bigint, grid = 300n) => at - (((at % grid) + grid) % grid);

/** The pool at its own address, a curve on its way launched at `launch`, or (with `stamp`) one that completed at `stamp`. */
const pool = (w: Parameters<Scenario>[0], launch?: bigint, stamp?: bigint) =>
  putFixture(w, "dbc-pool-stage0", {
    mutate: (_d, view) => {
      if (launch !== undefined) view.setBigUint64(AT.activation, launch, true);
      if (stamp === undefined) return;
      view.setUint8(AT.stage, 1);
      view.setBigUint64(AT.stamp, stamp, true);
    },
  });
const config = (w: Parameters<Scenario>[0], timed: boolean) =>
  putFixture(w, "dbc-config-85sol", { mutate: (d) => timed && (d[AT.activationType] = 1) });

const graduates =
  (q: string, kind: ReaderKind, within: boolean): Scenario =>
  (w, usdc) =>
    yes(
      w,
      usdc,
      `question ${q}`,
      { kind, house: true, sources: within ? [SubjectSource.DbcGraduation] : undefined },
      async () => {
        const launch = within ? (await nowOf(w)) - 600n : undefined;
        const metric = await pool(w, launch);
        const curveConfig = await config(w, within);
        const deadlineAt = within ? launch! + WINDOW : onGrid((await nowOf(w)) + 7n * 86_400n);
        return {
          ask: { kind, metric, target: within ? WINDOW : THRESHOLD, deadlineAt },
          open: { curveConfig },
          reach: async () => void (await pool(w, launch, await nowOf(w))),
        };
      },
    );

export const dbcCampaignRuns: Record<string, Scenario> = {
  "24": graduates("24", ReaderKind.DbcGraduated, false),
  "35": graduates("35", ReaderKind.DbcGraduatedWithin, true),
};

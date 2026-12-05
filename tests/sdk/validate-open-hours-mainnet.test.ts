/**
 * Purpose: the SDK refuses gold outside its hours on EVERY cluster, as the devnet binary does (Sprint 56, item 9 [FD 2026-12-04, "Trava na 57,
 *          site já"]; the mainnet program has no window of its own): each gold opening of validate-open-hours.test.ts at its edges (Sunday's last
 *          second, Friday's close, 20:00 UTC, a Saturday, both ends), kind 0, is fed to `validateOpenCampaign` told the MAINNET cluster
 *          BEFORE it is sent, then to the devnet binary through `expectParity` (the SDK on the devnet cluster and the program, which must agree
 *          too); the mainnet verdict must be the binary's. A crypto feed on a Saturday night is accepted on the mainnet cluster. Needs the SBF
 *          build. Filter: `bun test tests/ -t "sdk refuses gold outside its hours on mainnet"`.
 * Version: 0.1.0
 * Sprint:  56 (lane qc)
 */
import { describe, expect, test } from "bun:test";

import type * as I from "../brot/instructions";
import { openArgs } from "../brot/opening";
import { clockAt, p1World, utc, version, xauAccount, XAU_FEED_ID } from "../brot/p1-support";
import * as P from "../brot/program";
import { expectParity, sdkVerdict } from "./open-parity";

type Expected = Parameters<typeof expectParity>[2];

describe("sdk refuses gold outside its hours on mainnet, as the devnet binary does", () => {
  // Kind 8 does not open on the mainnet cluster in this world (`ReaderKindNotOpen`, row 1, before the window): its window is held by
  // contract-feed-hours.test.ts (`requireFeedWindow`, both clusters).
  for (const kind of [P.ReaderKind.PriceTouch]) {
    test(`kind ${kind}: the window's edges, on the mainnet cluster and on the binary`, async () => {
      const w = await p1World("unset");
      const metric = await xauAccount();
      const close = {};
      const both = async (expected: Expected, opens: bigint, deadlineAt: bigint, over: Partial<I.OpenArgs> = {}) => {
        await clockAt(w, opens);
        const args = { kind, feedId: XAU_FEED_ID, deadlineAt, expectedParamsVersion: await version(w), ...close };
        const slots = over.feedId !== undefined ? {} : { metric };
        // The mainnet cluster's verdict, read before anything is sent (a sent opening would change the accounts it reads).
        const mainnet = await sdkVerdict(w, w.creator, openArgs(w, { ...args, ...over }), slots, { feeds: "mainnet" });
        expect(mainnet.ok ? "accepted" : mainnet.refusal.errorName).toBe(expected);
        await expectParity(w, w.creator, expected, { ...args, ...over }, slots);
      };
      await both("accepted", utc(0, 0), utc(4, 19, 59, 59)); // Monday's first second to Friday's last window second
      await both("OutsideMarketWindow", utc(-1, 23, 59, 59), utc(1, 12)); // Sunday's last second
      await both("accepted", utc(1, 19, 59, 59), utc(2, 12));
      await both("OutsideMarketWindow", utc(1, 20), utc(2, 12, 30)); // the opening at 20:00 UTC
      await both("accepted", utc(1, 12), utc(2, 19, 59, 59));
      await both("OutsideMarketWindow", utc(1, 12, 5), utc(2, 20)); // the deadline at 20:00 UTC
      await both("OutsideMarketWindow", utc(5, 12), utc(7, 12)); // a Saturday
      await both("OutsideMarketWindow", utc(4, 12), utc(5, 12)); // Friday to Saturday
      await both("accepted", utc(5, 23), utc(6, 23), { feedId: P.BTC_USD_FEED_ID }); // a crypto feed is open all week
    });
  }
});

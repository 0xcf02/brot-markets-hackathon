/**
 * Purpose: A-10 / X0.7 for P-1c (QUESTION-FORMATS-SPEC 1.0.2 section 7.10): each gold opening of
 *          tests/brot/p1c-window.test.ts fed to `validateOpenCampaign` and to the program, kinds 0 and 8, both giving the
 *          same verdict at every edge of the window, at night and on a Saturday, for the opening and for the deadline;
 *          the refusal in the program's order (after row 5's schedule, before the reader's rows 2 to 4); a crypto feed
 *          open on a Saturday night. Needs the SBF build. Filter: `bun test tests/ -t "sdk refuses gold outside its hours"`.
 * Version: 0.1.0
 * Sprint:  45 (lane qw)
 */
import { describe, test } from "bun:test";

import { BTC_PRICE } from "../brot/flows";
import type * as I from "../brot/instructions";
import { STALE } from "../brot/opening";
import { clockAt, p1World, utc, version, xauAccount, XAU_FEED_ID } from "../brot/p1-support";
import * as P from "../brot/program";
import { setPriceAccount } from "../brot/setup";
import { expectParity } from "./open-parity";

type Expected = Parameters<typeof expectParity>[2];

describe("sdk refuses gold outside its hours, as the program does", () => {
  for (const kind of [P.ReaderKind.PriceTouch, P.ReaderKind.PriceAtClose]) {
    test(`kind ${kind}: both ends of the window, at night and on a Saturday`, async () => {
      const w = await p1World("unset");
      const metric = await xauAccount();
      const close = kind === P.ReaderKind.PriceAtClose ? { target: BTC_PRICE } : {};
      const both = async (expected: Expected, opens: bigint, deadlineAt: bigint, over: Partial<I.OpenArgs> = {}) => {
        await clockAt(w, opens);
        const args = { kind, feedId: XAU_FEED_ID, deadlineAt, expectedParamsVersion: await version(w), ...close };
        const btc = over.feedId !== undefined;
        await expectParity(w, w.creator, expected, { ...args, ...over }, btc ? {} : { metric });
      };
      await both("accepted", utc(0, 0), utc(4, 19, 59, 59));
      await both("OutsideMarketWindow", utc(-1, 23, 59, 59), utc(1, 12));
      await both("accepted", utc(1, 19, 59, 59), utc(2, 12));
      await both("OutsideMarketWindow", utc(1, 20), utc(2, 12, 30));
      await both("accepted", utc(1, 12), utc(2, 19, 59, 59));
      await both("OutsideMarketWindow", utc(1, 12, 5), utc(2, 20));
      await both("OutsideMarketWindow", utc(1, 22), utc(2, 13));
      await both("OutsideMarketWindow", utc(5, 12), utc(7, 12));
      await both("OutsideMarketWindow", utc(4, 12), utc(5, 12));
      // The order: row 5's schedule first (a deadline too soon), the window before the reader (a stale price).
      await both("DurationTooShort", utc(5, 12), utc(5, 12, 1));
      await clockAt(w, utc(5, 13));
      setPriceAccount(w.client, metric, "pyth-btc-usd-devnet", { publishTime: STALE, feedId: XAU_FEED_ID });
      const args = { kind, feedId: XAU_FEED_ID, deadlineAt: utc(7, 13), expectedParamsVersion: await version(w) };
      await expectParity(w, w.creator, "OutsideMarketWindow", { ...args, ...close }, { metric });
      // A crypto feed opens and ends on a Saturday night.
      await both("accepted", utc(5, 23), utc(6, 23), { feedId: P.BTC_USD_FEED_ID });
    });
  }
});

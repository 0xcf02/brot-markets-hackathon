/**
 * Purpose: the price touch of today's kind 0 in both directions (QUESTION-EXPANSION-INVENTORY rows 1, 2, 3, 9, 10, 12), SOL and USDC, on captured
 *          MAINNET Pyth bytes (BTC, ETH, WIF, BONK; a feed with no capture, FARTCOIN and gold, wears BTC's bytes under its own feed id): a
 *          campaign opens on the feed's sponsored account, bakers join both sides, a YES proof past the target (the whole confidence band) is
 *          written, and the campaign resolves YES, is reviewed and paid, its snapshot recomputed by the run. `1` BTC above, `2` ETH FALLS
 *          (direction Below, the comparison and the canonical direction a falls question needs), `3` WIF falls 10%, `10` BONK above, `12`
 *          FARTCOIN falls, `9` gold inside its weekday window (P-1c: opened and due 00:00 to 20:00 UTC Monday to Friday; the run opens on a
 *          Wednesday, refuses a deadline at 20:00 and a Saturday opening, and touches the target at noon).
 * Version: 0.1.0
 * Sprint:  56 (lane qp, fix round)
 */
import { ReaderKind } from "@brot/sdk/read";

import * as P from "../../../tests/brot/program";
import { expectOk, expectRefusal, send } from "../../validator/rpc";
import { newCx, openKind } from "./campaign-flow";
import { BUDGET } from "./facts";
import { feedOf, fresh, LIVE, postProof, sponsoredOf, track, writeSponsored } from "./prices";
import type { Plan } from "./campaign-contest";
import { yes } from "./q-kinds";
import type { Scenario } from "./scenarios";
import { advance, binary, nowOf, switchOn, travel, type QWorld } from "./world";

const onGrid = (at: bigint, grid = 300n) => at - (((at % grid) + grid) % grid);
const WEDNESDAY_10 = 1_796_810_400n;
const SATURDAY_10 = 1_797_069_600n;

/** One touch question: `pct` percent past the feed's price in its direction, a proof written a little further past it. */
export const touch =
  (q: string, symbol: string, below: boolean, pct: bigint, gold = false, end?: Plan): Scenario =>
  (w: QWorld, usdc: boolean) => {
    const price = LIVE[symbol]!;
    const target = below ? (price * (100n - pct)) / 100n : (price * (100n + pct)) / 100n;
    const beyond = below ? target - target / 100n : target + target / 100n;
    return yes(
      w,
      usdc,
      `question ${q}`,
      { kind: ReaderKind.PriceTouch },
      async (cx) => {
        if (gold) await travel(w, { timestamp: WEDNESDAY_10 });
        track(symbol);
        await fresh(w);
        const metric = await sponsoredOf(symbol);
        const feedId = Uint8Array.from(Buffer.from(feedOf(symbol).hex, "hex"));
        const direction = below ? P.Direction.Below : P.Direction.Above;
        const deadlineAt = gold ? WEDNESDAY_10 + 5n * 3_600n : onGrid((await nowOf(w)) + 7n * 86_400n);
        if (gold && binary() === "devnet") {
          // P-1c: a deadline at 20:00 (the window's end is excluded) and an opening on a Saturday are refused.
          const late = await openKind(
            cx,
            { kind: ReaderKind.PriceTouch, metric, target, deadlineAt: deadlineAt + 5n * 3_600n, feedId, direction },
            "gold at 20:00",
          );
          expectRefusal(
            await send(w.rpc, late.creator, [BUDGET, late.ix]),
            "OutsideMarketWindow",
            "a gold deadline at 20:00 UTC",
          );
        }
        return {
          ask: { kind: ReaderKind.PriceTouch, metric, target, deadlineAt, feedId, direction },
          reach: async () => {
            if (gold) await advance(w, WEDNESDAY_10 + 2n * 3_600n - (await nowOf(w)));
            const at = await nowOf(w);
            await writeSponsored(w, symbol, { price: beyond, conf: 1n, publishTime: at });
          },
        };
      },
      end && { ...end, proof: async () => postProof(w, symbol, beyond, await nowOf(w), (await nowOf(w)) - 1n) },
    );
  };

/** Gold's other refusal: the same question opened on a Saturday (outside Monday to Friday). */
const goldSaturday: Scenario = async (w, usdc) => {
  await switchOn(w, "kind 0", { features: usdc ? 256 : 0, kinds: [ReaderKind.PriceTouch] });
  await travel(w, { timestamp: SATURDAY_10 });
  track("XAU");
  await fresh(w);
  const cx = await newCx(w, usdc);
  const metric = await sponsoredOf("XAU");
  const feedId = Uint8Array.from(Buffer.from(feedOf("XAU").hex, "hex"));
  const ask = {
    kind: ReaderKind.PriceTouch,
    metric,
    target: (LIVE.XAU! * 102n) / 100n,
    deadlineAt: SATURDAY_10 + 3_600n,
    feedId,
  };
  const o = await openKind(cx, ask, "gold on a Saturday");
  const sent = await send(w.rpc, o.creator, [BUDGET, o.ix]);
  if (binary() === "mainnet") {
    // MEASURED: P-1c's window check is behind `question-formats`, which the mainnet build refuses, so gold opens on a Saturday there.
    expectOk(sent, "a gold opening on a Saturday, mainnet build");
    return "the MAINNET build opens gold on a Saturday (P-1c is behind question-formats): the window is not enforced there";
  }
  expectRefusal(sent, "OutsideMarketWindow", "a gold opening on a Saturday");
  return "a gold opening on a Saturday is OutsideMarketWindow";
};

export const touchRuns: Record<string, Scenario> = {
  "1": touch("1", "BTC", false, 2n),
  "2": touch("2", "ETH", true, 2n),
  "3": touch("3", "WIF", true, 10n),
  "10": touch("10", "BONK", false, 2n),
  "11": touch("11", "PUMP", false, 2n),
  "12": touch("12", "FARTCOIN", true, 2n),
  "13": touch("13", "JUP", false, 2n),
  "15": touch("15", "USDE", false, 2n),
  "16": touch("16", "TRUMP", false, 2n),
  "17": touch("17", "HYPE", false, 2n),
  "14": touch("14", "JITOSOL", false, 2n),
  "9": touch("9", "XAU", false, 2n, true),
  "9s": goldSaturday,
};

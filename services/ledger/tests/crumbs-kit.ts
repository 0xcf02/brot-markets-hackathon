/**
 * Purpose: what the Crumbs tests share (Sprint 32; crumbs.test.ts, crumbs-week.test.ts): two finalized campaigns where
 *          A and the seeder lose, their fees collected in 2027-W05 (and, on request, a third whose fee disagrees with
 *          its snapshot), built by the real ingest; the price ledger with one SOL/USD row at US$150 near the week's
 *          end; and a redemption's answered challenge, as crumbs/challenges.ts returns one once its signature verifies.
 * Version: 0.1.0 (the review: taken out of crumbs.test.ts; the answered challenge built here)
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 */
import type { Answered } from "../src/crumbs/challenges";
import { PRICES } from "../src/domains";
import { storePrice } from "../src/prices/recorder";
import { paramsFromConfig } from "../src/prices/valuation";
import { openDomain } from "../src/store";
import { addr, Chain, configWith, DAY, FEB, SOL, USD } from "./statement-kit";

export const PARAMS = paramsFromConfig({ entryPriceMaxAge: 120, maxPriceConfBps: 50 });
export const [CREATOR, A, B, SEEDER] = [addr(1), addr(2), addr(3), addr(4)];
export const W05 = FEB; // 2027-W05 runs from Monday 1 February 2027

/**
 * Two campaigns where A and the seeder lose, the fees collected in week 5; `badFee` adds one whose fee disagrees;
 * `week6` adds one whose 1 SOL fee is collected in week 6, and moves the chain time past week 6.
 */
export async function lost(o: { badFee?: boolean; week6?: boolean } = {}) {
  const chain = new Chain();
  chain.add(FEB, [configWith()]);
  chain.campaign({
    ...{ address: addr(10), creator: CREATOR, openedAt: FEB + 100, id: 1n, outcome: 2 },
    joins: [
      { baker: A, side: 0, amount: 30n * SOL, t: FEB + 200, usd: 2_999_999_999n }, // 2,999 Crumbs
      { baker: SEEDER, side: 0, amount: 10n * SOL, t: FEB + 201, usd: 1_000n * USD, flags: 2 }, // a seeder join: none
      { baker: SEEDER, side: 0, amount: SOL, t: FEB + 202, usd: 150n * USD }, // its plain join: 150
      { baker: B, side: 1, amount: 40n * SOL, t: FEB + 203, usd: 6_000n * USD }, // the winner: none
    ],
    ...{ finalizedAt: FEB + DAY, collectedAt: FEB + DAY + 10 },
  });
  chain.campaign({
    ...{ address: addr(11), creator: CREATOR, openedAt: FEB + 300, id: 2n, outcome: 2 },
    joins: [
      { baker: A, side: 0, amount: SOL, t: FEB + 400, usd: 999_999n }, // 0 Crumbs
      { baker: B, side: 1, amount: SOL, t: FEB + 401, usd: 150n * USD },
    ],
    ...{ finalizedAt: FEB + 2 * DAY, collectedAt: FEB + 2 * DAY + 10 },
  });
  if (o.badFee === true)
    chain.campaign({
      ...{ address: addr(13), creator: CREATOR, openedAt: FEB + 500, id: 4n, outcome: 2 },
      joins: [
        { baker: B, side: 0, amount: SOL, t: FEB + 600, usd: 150n * USD },
        { baker: A, side: 1, amount: SOL, t: FEB + 601, usd: 150n * USD },
      ],
      ...{ finalizedAt: FEB + 3 * DAY, collectedAt: FEB + 3 * DAY + 10, feeOffset: 1n },
    });
  if (o.week6 === true)
    chain.campaign({
      ...{ address: addr(14), creator: CREATOR, openedAt: FEB + 7 * DAY + 100, id: 5n, outcome: 2 },
      joins: [
        { baker: B, side: 0, amount: 10n * SOL, t: FEB + 7 * DAY + 200, usd: 1_500n * USD },
        { baker: A, side: 1, amount: SOL, t: FEB + 7 * DAY + 201, usd: 150n * USD },
      ],
      ...{ finalizedAt: FEB + 8 * DAY, collectedAt: FEB + 8 * DAY + 10 },
    });
  chain.add(FEB + (o.week6 === true ? 15 : 8) * DAY, [configWith()]); // the chain time past the last week
  return chain.indexer();
}

/** The price ledger with a SOL/USD row at US$150, 30 s before the end of week 5 and of each later week asked. */
export function prices(weeks = 1) {
  const p = openDomain(":memory:", PRICES);
  for (let w = 1; w <= weeks; w += 1) {
    const row = { publishTime: BigInt(W05 + 7 * w * DAY - 30), price: 15_000_000_000n, conf: 1n, exponent: -8 };
    storePrice(p, { ...row, postedSlot: 1n, source: "chain" }, 0);
  }
  return p;
}

let nonces = 0;
/** A redemption's answered challenge for `crumbs` of `wallet`'s Crumbs, with a nonce of its own. */
export function answered(wallet: string, crumbs: number): Answered {
  nonces += 1;
  const nonce = nonces.toString(16).padStart(32, "0");
  return { nonce, wallet, purpose: "redeem", crumbs, expiresAt: 0, message: `the signed text of ${nonce}` };
}

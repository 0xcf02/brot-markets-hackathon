/**
 * Purpose: a pot's Crumbs inputs cross to the ledger (Sprint 50, lane qs, the fix round: coordinator M7 and M8, red team's
 *          open question), no cluster: an indexer file built by the real ingest, a pot's `crumbs_inputs` row (`losing_side`
 *          "Net", the pot's address) read by the ledger's `accrualOf` and `balanceOf` as a balance of US$1 a Crumb on the
 *          net loss, SOL and USDC alike; a join the program did not price is held with a reason that says what the ledger
 *          lacks and credits nothing; a wallet that made money earns none; the wallet's own read finds no gap in a pot
 *          that is whole and one in a pot with a hole. The team's cutoff snapshot counts a pot's row from its `PotFinalized` block time
 *          (ledger/src/crumbs/accrual.ts, Sprint 50's fix round). Fails at 295de9d2 on the held reason.
 * Version: 0.1.0
 * Sprint:  50 (lane qs: the fix round)
 */
import { describe, expect, test } from "bun:test";
import { PotSettleMode } from "@brot/sdk/read";

import { accrualOf, balanceOf } from "../../ledger/src/crumbs/accrual";
import { crumbsSnapshot } from "../../ledger/src/crumbs/snapshot";
import { CRUMBS, PRICES } from "../../ledger/src/domains";
import { paramsFromConfig } from "../../ledger/src/prices/valuation";
import { walletAsOf } from "../../ledger/src/statements/facts";
import { openDomain } from "../../ledger/src/store";
import { indexed } from "./cake-born";
import * as P from "./pot-chain";
import { CAKE } from "./pot-life";

const PARAMS = paramsFromConfig({ entryPriceMaxAge: 120, maxPriceConfBps: 50 });
const [A, B] = [P.BAKER_A, P.BAKER_B];
const USD = 1_000_000n;
const rec = (i: number, time: bigint) => ({ i, value: 1_000n * BigInt(i + 1), time, slot: 100n, exponent: -8 });
const at = (n: number, ...events: Parameters<typeof P.landed>[2]) =>
  P.landed(String.fromCharCode(98 + n), 11 + n, events, [P.POT, CAKE]);

/** A wins 3 SOL on answer 1; B loses 1 SOL (US$150) on answer 0; `bFlags` 8 is a join the program did not price. */
function pot(mode: PotSettleMode, bFlags = 0) {
  const txs = [P.opening(P.askF4, CAKE)];
  txs.push(at(0, P.joined(1n, A, 1, 2n * P.SOL, { usdMicros: 300n * USD })));
  txs.push(at(1, P.joined(2n, B, 0, P.SOL, { usdMicros: 150n * USD, flags: bFlags })));
  txs.push(at(2, P.recorded(CAKE, 3n, 0, [rec(0, P.OPENS), rec(1, P.OPENS), rec(2, P.OPENS)])));
  txs.push(at(3, P.recorded(CAKE, 4n, 1, [rec(0, P.DEADLINE), rec(1, P.DEADLINE), rec(2, P.DEADLINE)])));
  txs.push(at(4, P.resolvedCake(CAKE, 5n, 0b10)));
  txs.push(at(5, P.confirmed(6n), P.finalized(7n, mode, 0b10)));
  txs.push(at(6, P.entrySettled(8n, A, 1, 2_800_000_000n, 2n * P.SOL), P.entrySettled(9n, B, 0, 0n, P.SOL)));
  txs.push(at(7, P.feeCollected(10n, 100_000_000n), P.shareSettled(11n, 10_000_000n), P.prizeSettled(12n, 4n * P.SOL)));
  txs.push(at(8, P.closedPot(13n)));
  return txs;
}
const prices = () => openDomain(":memory:", PRICES);

describe("a pot's Crumbs rows in the ledger", () => {
  test("a net loss is 1 Crumb per US$1 of it, and a wallet that made money earns none", async () => {
    const indexer = await indexed(pot(PotSettleMode.Split));
    const rows = accrualOf(indexer, prices(), PARAMS);
    expect(rows.map((r) => [r.campaign, r.baker, r.crumbs, r.held])).toEqual([[P.POT, B, 150n, null]]);
    expect(balanceOf(rows, 0n)).toMatchObject({ earned: 150n, balance: 150n, pending: 0 });
    expect(accrualOf(indexer, prices(), PARAMS, A)).toEqual([]);
    // The wallet's own read checks the pot for a gap first: a whole pot passes it (the fake file names no cluster, the
    // next check), a pot with a hole in its events is refused as a campaign with one is.
    expect(() => walletAsOf(indexer, B)).toThrow("names no cluster");
    const holed = await indexed(pot(PotSettleMode.Split).filter((_, i) => i !== 3));
    expect(() => walletAsOf(holed, B)).toThrow("has a gap");
  });

  test("a pot's row carries its PotFinalized time, so the team's cutoff snapshot counts it (and not before it)", async () => {
    const indexer = await indexed(pot(PotSettleMode.Split));
    const [row] = accrualOf(indexer, prices(), PARAMS, B);
    expect(row!.finalizedAt).toBe(1_800_000_016); // the fake chain's block time of its slot: 1,800,000,000 + 16
    const snap = (at: number) =>
      crumbsSnapshot({
        ...{ indexer, prices: prices(), params: PARAMS, crumbs: openDomain(":memory:", CRUMBS), at },
        asOf: { slot: 100n, chainTime: 1_800_000_500, genesis: "g" },
      }).wallets;
    expect(snap(1_800_000_100)).toEqual([{ wallet: B, earned: "150", redeemed: "0", balance: "150", pending: 0 }]);
    expect(snap(1_800_000_016)).toEqual([]); // before it was final: not counted
  });

  test("a NobodyRight pot earns Crumbs on the net loss (Ronaldo, 2026-11-25), a OneSided one and a refund none", async () => {
    const loss = async (mode: PotSettleMode) => balanceOf(accrualOf(await indexed(pot(mode)), prices(), PARAMS, B), 0n);
    expect((await loss(PotSettleMode.NobodyRight)).earned).toBe(150n);
    expect((await loss(PotSettleMode.OneSided)).earned).toBe(0n);
    expect((await loss(PotSettleMode.Refund)).earned).toBe(0n);
  });

  test("a join the program did not price is held, says what the ledger lacks, and credits nothing", async () => {
    const rows = accrualOf(await indexed(pot(PotSettleMode.Split, 8)), prices(), PARAMS, B);
    expect(rows).toHaveLength(1);
    expect([rows[0]!.crumbs, rows[0]!.usdMicros]).toEqual([0n, null]);
    expect(rows[0]!.held).toContain("the ledger fills a missing price only from a campaign's entries");
    expect(balanceOf(rows, 0n)).toMatchObject({ earned: 0n, pending: 1 });
  });
});

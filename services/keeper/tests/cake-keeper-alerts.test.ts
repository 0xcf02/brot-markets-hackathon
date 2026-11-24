/**
 * Purpose: the Cake duties' alerts and failure paths on LiteSVM with the binary (Sprint 47's fix round; coordinator M3,
 *          M4, L5 and L8; red team M5) [ORCH 2026-11-24]: a pool nobody updated is updated by the keeper once the
 *          epoch's wait has passed, and its failure (LiteSVM holds no SPL stake pool program) alerts once with the
 *          transaction's own error and backs off; with KEEPER_CAKE=off only the 30-day backstop resolves, after its
 *          one-day alert; a price record that keeps failing alerts early (third try) and in the grace's last eighth;
 *          a dry run counts as a try and backs off. Needs the SBF build (the devnet one).
 * Version: 0.1.0
 * Sprint:  47 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";

import { readCampaign } from "../../../tests/brot/flows";
import * as P from "../../../tests/brot/program";
import { later, minuteOf, openCake } from "../../../tests/brot/questions-cake-flow";
import { addressBytes, cakeWorld, Format, onGrid, Source } from "../../../tests/brot/questions-cake-kit";
import {
  capturedTotals,
  clockInEpoch,
  E,
  POOL_A,
  POOL_B,
  setPool,
  STAKE_POOL_PROGRAM,
} from "../../../tests/brot/questions-cake-pools";
import { readCake } from "../../../tests/brot/questions-cake-read";
import { setRawAccount } from "../../../tests/brot/readers";
import { expectOk, now, setTime } from "../../../tests/brot/setup";
import { poolKeys } from "../src/stake-pool-update";
import { cakeKeeperOn } from "./kit/cake-keeper";
import { capturedTx } from "./kit/tx-shape";

const WEEK = 7n * P.DAY;
const priceDuel = (t0: bigint) => ({
  format: Format.Duel,
  subjects: [
    { source: Source.PythPrice, group: 0, feed: "SOL" as const },
    { source: Source.PythPrice, group: 1, feed: "ETH" as const },
  ],
  deadlineAt: onGrid(t0 + WEEK), // the question grid (lane qp's fix round)
  orderDesc: 0,
});

describe("the Cake duties' alerts and failure paths", () => {
  test("a pool nobody updated: the keeper's update is attempted after the wait, alerts once on failure, backs off", async () => {
    const w = await cakeWorld();
    const T = now(w.client) - 40_000n;
    const [A, B] = [capturedTotals(POOL_A), capturedTotals(POOL_B)];
    clockInEpoch(w, E, 100_000n, T);
    setPool(w, POOL_A, E, A.total, A.supply);
    setPool(w, POOL_B, E, B.total, B.supply);
    // POOL_A is the captured devnet pool (azFV…): its validator list as captured, so the keeper builds its update.
    const list = Uint8Array.from(Buffer.from(capturedTx("validator-list.json").value.data[0], "base64"));
    const listAt = poolKeys(
      new Uint8Array((w.client.svm.getAccount(POOL_A.at) as { data: Uint8Array }).data),
    )!.validatorList;
    setRawAccount(w.client, listAt as Address, list, STAKE_POOL_PROGRAM);
    const aFirst = Buffer.compare(Buffer.from(addressBytes(POOL_A.at)), Buffer.from(addressBytes(POOL_B.at))) < 0;
    const pools = aFirst ? [POOL_A, POOL_B] : [POOL_B, POOL_A];
    const subjects = pools.map((p, group) => ({ source: Source.StakePoolYield, group, pool: p.at }));
    const o = await openCake(w, {
      ...{ format: Format.Duel, subjects, deadlineAt: onGrid(T + 650_000n), epochStart: E + 1n, epochEnd: E + 3n },
      orderDesc: 0,
    });
    expectOk(o.sent);
    const k = await cakeKeeperOn(w, { stepMs: 1 });
    clockInEpoch(w, E + 1n, 10n, T); // inside the wait: B updated by someone, A by nobody yet
    setPool(w, POOL_B, E + 1n, B.total, B.supply);
    await k.cycle();
    const failed = () => k.alerts.filter((a) => a.startsWith("cake_pool_update_failed"));
    expect(failed()).toEqual([]);
    clockInEpoch(w, E + 1n, 2_000n, T); // past the wait: the keeper's own update of A, refused here
    await k.cycle();
    await k.cycle(); // inside its back-off: not attempted again
    expect(failed()).toEqual([`cake_pool_update_failed:${POOL_A.at}:${E + 1n}`]);
    expect(k.deps.memory.tries(`pool:${POOL_A.at}:${E + 1n}`)).toBe(1);
  });

  test("KEEPER_CAKE=off: nothing recorded, the backstop alerted a day before, then resolved MissedWindow", async () => {
    const w = await cakeWorld();
    const ask = priceDuel(now(w.client));
    const o = await openCake(w, ask);
    const k = await cakeKeeperOn(w, { backstopOnly: true });
    later(w, 10n);
    await k.cycle();
    expect([readCake(w, o.cake).recorded, k.asked.length]).toEqual([0, 0]);
    const backstop = ask.deadlineAt + 2_592_000n;
    setTime(w.client, backstop - 3_600n);
    expect((await k.cycle()).report.resolved).toBe(0);
    expect(k.alerts).toContain(`cake_backstop_near:${o.cake}`);
    setTime(w.client, backstop + 1n);
    expect((await k.cycle()).report.resolved).toBe(1);
    expect(readCampaign(w, o.campaign)).toMatchObject({
      outcome: P.Outcome.Void,
      void_reason: P.VoidReason.MissedWindow,
    });
  });

  test("a price record that keeps failing: alerted early, then in the grace's last eighth", async () => {
    const w = await cakeWorld();
    const o = await openCake(w, priceDuel(now(w.client)));
    const opens = minuteOf(now(w.client));
    const k = await cakeKeeperOn(w, { fail: true });
    later(w, 10n);
    for (let i = 0; i < 3; i++) await k.cycle();
    expect(k.alerts.filter((a) => a.endsWith(":early"))).toEqual([
      `cake_grace_ending:${o.cake}:0:0:early`,
      `cake_grace_ending:${o.cake}:1:0:early`,
    ]);
    expect(k.alerts.some((a) => a.endsWith(":ending"))).toBe(false);
    setTime(w.client, opens + BigInt(readCake(w, o.cake).price_grace_secs) - 600n);
    await k.cycle();
    expect(k.alerts.filter((a) => a.endsWith(":ending")).length).toBe(2);
  });

  test("a dry run is a try: it backs off, and records nothing", async () => {
    const w = await cakeWorld();
    const o = await openCake(w, priceDuel(now(w.client)));
    const k = await cakeKeeperOn(w, { stepMs: 1 });
    k.landing.dryRun = true;
    later(w, 10n);
    await k.cycle();
    await k.cycle();
    expect([k.asked.length, k.deps.memory.tries(`price:${o.cake}:0:0`), readCake(w, o.cake).recorded]).toEqual([
      1, 1, 0,
    ]);
  });
});

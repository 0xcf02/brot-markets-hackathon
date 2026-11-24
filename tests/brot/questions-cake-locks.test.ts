/**
 * Purpose: a kind 19 Cake on stake pools after its birth (QUESTION-FORMATS-SPEC 1.0.3 sections 3.2, 3.4 and 6.3),
 *          through the binary in LiteSVM on the captured devnet pools: the join locks by the Clock at their edges, a
 *          yield taking joins in E1 − 2 and locked from E1 − 1, a size taking them in E1 − 1 and locked from E1, in SOL
 *          and in USDC; and a pool with no supply at E1, which records zero, a −100% change that decides the duel (red
 *          team RT2, decision 18 reversed [FD 2026-11-24]), or at E0, which leaves no starting value, so the Cake voids
 *          `UnreadableAccount` (RT2b). Needs the SBF build (the devnet one). Filter:
 *          `bun test tests/ -t "kind 19 pool locks"`.
 * Version: 0.2.0 (Sprint 48: RT2 decides, RT2b still voids; 0.1.0)
 * Sprint:  47 (the fix round: ORCH 2026-11-24, decision 18; coordinator L-1, red team M2); 48
 */
import { describe, expect, test } from "bun:test";

import { join } from "./flows";
import * as P from "./program";
import { cakeRecordIx, cakeResolveIx, openCake } from "./questions-cake-flow";
import { CakeState, Source, type Subject } from "./questions-cake-kit";
import { capturedTotals, clockInEpoch, E, freshSolUsd, poolWorld, setPool } from "./questions-cake-pools";
import { readCake } from "./questions-cake-read";
import { expectError, expectOk, fundedWallet, send } from "./setup";
import { joinUsdc, USD, usdcBaker } from "./usdc-support";

describe("kind 19 pool locks", () => {
  for (const usdc of [false, true]) {
    test(`joins at the locks' edges, ${usdc ? "USDC" : "SOL"}: a yield's from E1 − 1, a size's from E1`, async () => {
      for (const source of [Source.StakePoolYield, Source.StakePoolSize]) {
        const { w, T, order, ask } = await poolWorld();
        const subjects = order.map((p, group): Subject => ({ source, group, pool: p.at }));
        const o = await openCake(w, ask(subjects, { usdc }));
        expectOk(o.sent);
        const joinIn = async (epoch: bigint) => {
          clockInEpoch(w, epoch, 10n, T);
          freshSolUsd(w);
          if (!usdc) return join(w, await fundedWallet(w), o.campaign, { side: P.Side.Yes, amount: P.SOL });
          return joinUsdc(w, await usdcBaker(w), o.campaign, P.Side.Yes, 10n * USD);
        };
        // E1 is E + 3: the yield's rate for E1 is written by E1 − 1's first update, the size's by E1's.
        const [lastOpen, locked] = source === Source.StakePoolYield ? [E + 1n, E + 2n] : [E + 2n, E + 3n];
        expectOk(await joinIn(lastOpen));
        expectError(await joinIn(locked), "OutcomeKnowable");
      }
    });
  }

  test("a pool with no supply at E1 is a −100% change that decides (RT2); at E0 the Cake voids UnreadableAccount (RT2b)", async () => {
    for (const empty of [E + 3n, E + 1n]) {
      const { w, T, order, ask } = await poolWorld();
      const subjects = order.map((p, group): Subject => ({ source: Source.StakePoolYield, group, pool: p.at }));
      const o = await openCake(w, ask(subjects));
      expectOk(o.sent);
      const [t0, t1] = order.map(capturedTotals);
      for (const [epoch, what] of [
        [E + 1n, 0],
        [E + 3n, 1],
      ] as const) {
        clockInEpoch(w, epoch, 10n, T);
        // Group 0's last holder withdrew every token: a dust total over no supply. Group 1 grows 5 bps by E1.
        if (epoch === empty) setPool(w, order[0]!, epoch, 2_282_880n, 0n);
        else setPool(w, order[0]!, epoch, t0!.total, t0!.supply);
        setPool(w, order[1]!, epoch, t1!.total + (what === 1 ? (t1!.total * 5n) / 10_000n : 0n), t1!.supply);
        expectOk(
          await send(w, [
            cakeRecordIx(
              o.cake,
              o.campaign,
              what,
              0b11,
              order.map((p) => p.at),
            ),
          ]),
        );
      }
      expectOk(await send(w, [cakeResolveIx(o.cake, o.campaign)]));
      const cake = readCake(w, o.cake);
      if (empty === E + 3n) {
        // Group 0 at −100% against group 1's +5 bps: YES is "group 0 grew more", so NO (bit 1).
        expect([cake.state, cake.void_reason, cake.winners]).toEqual([CakeState.Resolved, P.VoidReason.None, 2]);
      } else {
        expect([cake.state, cake.void_reason]).toEqual([CakeState.Void, P.VoidReason.UnreadableAccount]);
      }
    }
  });
});

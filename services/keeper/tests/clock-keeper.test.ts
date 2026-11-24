/**
 * Purpose: the keeper and the program agree on kinds 9 and 10 (Sprint 46, lane qs), through the binary in LiteSVM
 *          behind the keeper's in-process RPC: at each Clock the keeper's prefilter (src/prefilter.ts, by
 *          src/clock-rules.ts) simulates exactly when the program's `resolve_campaign` decides, and never when it would
 *          answer `NotResolvableYet`; then the keeper's own resolve records YES at the first slot at or past N before
 *          the deadline, NO at the deadline's first second before N, and kind 10's NO inside its epoch (LiteSVM's
 *          stake syscall answers 0). Needs the SBF build (the devnet one). Filter: `bun test services/keeper -t
 *          "agree on kinds 9 and 10"`.
 * Version: 0.1.0
 * Sprint:  46 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";

import { readCampaign } from "../../../tests/brot/flows";
import * as P from "../../../tests/brot/program";
import {
  CLOCK_SYSVAR,
  clockAt,
  E0,
  firstSlot,
  opened,
  questionsWorld,
  S0,
  VOTE,
  type Clock,
  type QuestionsWorld,
} from "../../../tests/brot/questions-clock-kit";
import { fundedWallet, now } from "../../../tests/brot/setup";
import { readChainView } from "../src/chain";
import type { LandingContext } from "../src/landing";
import { worthSimulating } from "../src/prefilter";
import { tryResolve } from "../src/resolve";
import { chainRpc } from "./kit/litesvm-rpc";

const WEEK = 7n * P.DAY;
const N = S0 + 2_000_000n;

async function keeperOn(w: QuestionsWorld) {
  const payer = await fundedWallet(w, 10n);
  const chain = chainRpc(w);
  const landing = (dryRun: boolean): LandingContext => ({
    ...{ rpc: chain.rpc, payer, fees: { floor: 0n, ceiling: 1_000_000n, maxLamports: 1_000_000n }, batchMax: 10 },
    ...{ timing: { rebroadcastMs: 0, maxWaitMs: 5_000 }, dryRun },
  });
  /** At `clock`: the prefilter's verdict and what the program says to a simulated resolve. */
  const at = async (clock: Clock, campaign: Address) => {
    clockAt(w, clock);
    const view = await readChainView(chain.rpc, payer.address);
    const open = view.campaigns.find((c) => c.address === campaign)!;
    const verdict = worthSimulating(open.campaign, view.metrics.get(open.campaign.metricAccount) ?? null, view.chain);
    const attempt = (await tryResolve(landing(true), open)).attempt;
    return { simulate: verdict.simulate, decides: attempt !== "notYet", open };
  };
  return { landing, at };
}

describe("the keeper and the program agree on kinds 9 and 10", () => {
  test("kind 9 on a slot: simulated exactly when the program decides; YES at N before the deadline", async () => {
    const w = await questionsWorld();
    const D = now(w.client) + WEEK;
    const o = await opened(w, { kind: P.ReaderKind.ClockAtLeast, metric: CLOCK_SYSVAR, target: N, deadlineAt: D });
    const k = await keeperOn(w);
    for (const clock of [
      { slot: N - 1n, epoch: E0, unix: D - 100n },
      { slot: N - 1n, epoch: E0, unix: D },
      { slot: N - 1n, epoch: E0, unix: D + 1n },
      { slot: N, epoch: E0, unix: D },
    ]) {
      const r = await k.at(clock, o.campaign);
      expect([clock.slot - N, clock.unix - D, r.simulate]).toEqual([clock.slot - N, clock.unix - D, r.decides]);
    }
    const { open } = await k.at({ slot: N, epoch: E0, unix: D - 100n }, o.campaign);
    expect((await tryResolve(k.landing(false), open)).attempt).toBe("resolved");
    expect(readCampaign(w, o.campaign)).toMatchObject({ outcome: P.Outcome.Yes, void_reason: P.VoidReason.None });
  });

  test("kind 9 on a slot: NO at the deadline's first second, a slot short of N", async () => {
    const w = await questionsWorld();
    const D = now(w.client) + WEEK;
    const o = await opened(w, { kind: P.ReaderKind.ClockAtLeast, metric: CLOCK_SYSVAR, target: N, deadlineAt: D });
    const k = await keeperOn(w);
    const { open, simulate } = await k.at({ slot: N - 1n, epoch: E0, unix: D + 1n }, o.campaign);
    expect(simulate).toBe(true);
    expect((await tryResolve(k.landing(false), open)).attempt).toBe("resolved");
    expect(readCampaign(w, o.campaign)).toMatchObject({ outcome: P.Outcome.No, met_late: false });
  });

  test("kind 10: not before its epoch, decided at its first slot (NO here: LiteSVM's stake reads 0)", async () => {
    const w = await questionsWorld();
    const D = now(w.client) + WEEK;
    const E = E0 + 1n;
    const ask = { kind: P.ReaderKind.StakeShareAtLeast, metric: VOTE, target: 300n, deadlineAt: D, epoch: E };
    const o = await opened(w, ask);
    const k = await keeperOn(w);
    const before = await k.at({ slot: firstSlot(E) - 1n, epoch: E0, unix: D - 3_600n }, o.campaign);
    expect([before.simulate, before.decides]).toEqual([false, false]);
    const inE = await k.at({ slot: firstSlot(E), epoch: E, unix: D - 3_000n }, o.campaign);
    expect([inE.simulate, inE.decides]).toEqual([true, true]);
    expect((await tryResolve(k.landing(false), inE.open)).attempt).toBe("resolved");
    expect(readCampaign(w, o.campaign)).toMatchObject({ outcome: P.Outcome.No });
  });
});

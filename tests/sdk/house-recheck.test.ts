/**
 * Purpose: `recheck` for kinds 12 (`AmmLockedLpAtLeast`), 15 (`PepperGraduated`), 17 (`KaminoVaultFeesAtLeast`) and 18 (`HubBurnedAtLeast`): each campaign is opened by
 *          the house on the REAL captured account (edited where a vault must charge a fee), resolved by the binary in LiteSVM, and re-read
 *          through a local RPC: a curve's SOL and its stamp against the deadline (consistent while the stamp lies at or before it
 *          exactly when the campaign is YES), a vault's performance fees and the hub's burned total (counters that only grow: higher
 *          later is consistent, lower never). Needs the SBF build with lane qp-b's readers. Filter: `bun test tests/ -t "the recheck of kinds 12"`.
 * Version: 0.1.0
 * Sprint:  54 (lane qw)
 */
import { afterEach, describe, expect, test } from "bun:test";

import { recheck } from "@brot/sdk/read";
import { buildResolveCampaign } from "@brot/sdk/tx";

import { readCampaign } from "../brot/flows";
import { rewrite } from "../brot/join-campaign-support";
import { offsetOf } from "../brot/layouts";
import * as P from "../brot/program";
import { houseWorld, HOUSE_METRIC, realValues, setHouse } from "../brot/questions-house-kit";
import { clockAt } from "../brot/questions-clock-kit";
import { bake } from "../brot/questions-clock-settle";
import type { PoolsWorld } from "../brot/questions-pools-kit";
import { openedPool } from "../brot/questions-pools-open";
import { expectOk, now, send } from "../brot/setup";
import { CAMPAIGN } from "../brot/structs";
import { startFakeRpc, type FakeRpc } from "./fake-rpc";

const K = P.ReaderKind;
const REAL = realValues();
let rpc: FakeRpc | null = null;
afterEach(() => rpc?.close());

const after = (w: PoolsWorld, deadlineAt: bigint) => {
  const c = w.client.svm.getClock();
  clockAt(w, { slot: c.slot, epoch: c.epoch, unix: deadlineAt + 1n });
};

/** Opens by the house, two bakers join, `act` moves the account, the campaign is resolved (a YES at once, a NO after the deadline). */
async function resolved(kind: number, target: bigint, act: (w: PoolsWorld, deadlineAt: bigint) => void, late = false) {
  const w = await houseWorld();
  setHouse(w, { vault: { perf: 1_000n } });
  const deadlineAt = now(w.client) + 7n * P.DAY;
  const o = await openedPool(w, { kind, target, deadlineAt, metric: HOUSE_METRIC[kind] });
  await bake(w, o.campaign, false);
  act(w, deadlineAt);
  if (late) after(w, deadlineAt);
  expectOk(await send(w, [buildResolveCampaign({ campaign: o.campaign, metricAccount: HOUSE_METRIC[kind]! })]));
  rpc = startFakeRpc(w);
  return { w, o, k: readCampaign(w, o.campaign), deadlineAt };
}

describe("the recheck of kinds 12, 15, 17 and 18", () => {
  test("kind 12: the locked LP the program recorded, then more (consistent) or fewer (not)", async () => {
    const target = REAL.locked * 2n;
    const { w, o, k } = await resolved(K.AmmLockedLpAtLeast, target, (w) => setHouse(w, { locked: target }));
    expect(k.outcome).toBe(P.Outcome.Yes);
    expect(await recheck(o.campaign, rpc!.url)).toMatchObject({
      account: HOUSE_METRIC[K.AmmLockedLpAtLeast],
      field: "total_locked_lp",
      recorded: target,
      reread: target,
      matches: true,
      consistent: true,
    });
    setHouse(w, { locked: target + 7n });
    expect(await recheck(o.campaign, rpc!.url)).toMatchObject({
      reread: target + 7n,
      matches: false,
      consistent: true,
    });
    setHouse(w, { locked: target - 7n });
    expect(await recheck(o.campaign, rpc!.url)).toMatchObject({
      reread: target - 7n,
      matches: false,
      consistent: false,
    });
  });

  test("kind 15: the stamp at or before the deadline is a YES, a later one is not; a curve that never graduated is a NO", async () => {
    const stamp = (w: PoolsWorld) => now(w.client) - 100n;
    const yes = await resolved(K.PepperGraduated, REAL.pepperSeed, (w) =>
      setHouse(w, { curve: { phase: 2, real: 0n, stamp: stamp(w) } }),
    );
    expect(yes.k.outcome).toBe(P.Outcome.Yes);
    const seen = await recheck(yes.o.campaign, rpc!.url);
    expect(seen).toMatchObject({
      field: "real_sol_reserves",
      recorded: 0n,
      reread: 0n,
      matches: true,
      consistent: true,
    });
    expect(seen.note).toContain("the curve graduated at");
    // Resolved before the deadline, a graduated curve is a YES whatever its stamp (`stamped_resolution`): a stamp read later
    // past the deadline is no inconsistency of the recording (Pepper writes the stamp at graduation, so none can be).
    setHouse(yes.w, { curve: { phase: 2, real: 0n, stamp: yes.deadlineAt + 1n } });
    expect(await recheck(yes.o.campaign, rpc!.url)).toMatchObject({ consistent: true });
    rpc!.close();
    const never = await resolved(K.PepperGraduated, REAL.pepperSeed, () => {}, true);
    expect(never.k.outcome).toBe(P.Outcome.No);
    const no = await recheck(never.o.campaign, rpc!.url);
    expect(no).toMatchObject({ field: "real_sol_reserves", matches: true, consistent: true });
    expect(no.note).toBe("the curve has not graduated");
    rpc!.close();
    // Graduated, but only after the deadline: a NO, and the stamp says so.
    const late = await resolved(
      K.PepperGraduated,
      REAL.pepperSeed,
      (w, deadlineAt) => setHouse(w, { curve: { phase: 2, real: 0n, stamp: deadlineAt + 1n } }),
      true,
    );
    expect(late.k.outcome).toBe(P.Outcome.No);
    expect(await recheck(late.o.campaign, rpc!.url)).toMatchObject({ matches: true, consistent: true });
  });

  test("kind 15: a graduated curve with a stamp of zero or a negative one is a YES the program resolves before the deadline, a NO after it (differential L1)", async () => {
    for (const stamp of [0n, -5n]) {
      const early = await resolved(K.PepperGraduated, REAL.pepperSeed, (w) =>
        setHouse(w, { curve: { phase: 2, real: 0n, stamp } }),
      );
      expect(early.k.outcome).toBe(P.Outcome.Yes);
      expect(await recheck(early.o.campaign, rpc!.url)).toMatchObject({ matches: true, consistent: true });
      rpc!.close();
      // After the deadline a stamp of zero is "nothing shows it was in time": NO (flagged `met_late`), and the recheck agrees.
      const late = await resolved(
        K.PepperGraduated,
        REAL.pepperSeed,
        (w) => setHouse(w, { curve: { phase: 2, real: 0n, stamp } }),
        true,
      );
      expect(late.k.outcome).toBe(P.Outcome.No);
      expect(await recheck(late.o.campaign, rpc!.url)).toMatchObject({ matches: true, consistent: true });
      rpc!.close();
    }
  });

  test("kind 16 is closed: no campaign of it can exist, and a recheck of one is refused, never answered with another kind's note", async () => {
    const { w, o } = await resolved(K.AmmLockedLpAtLeast, REAL.locked * 2n, (w) =>
      setHouse(w, { locked: REAL.locked * 2n }),
    );
    rewrite(w, o.campaign, (d) => (d[offsetOf(CAMPAIGN, "kind")] = K.KaminoReserveFeesAtLeast));
    await expect(recheck(o.campaign, rpc!.url)).rejects.toThrow(/KaminoReserveFeesAtLeast \(kind 16\) is closed/);
  });

  test("kind 17: the performance fees the program recorded, then more (consistent) or fewer (not)", async () => {
    const { w, o, k } = await resolved(K.KaminoVaultFeesAtLeast, 1_100n, (w) =>
      setHouse(w, { vault: { perf: 1_100n } }),
    );
    expect(k.outcome).toBe(P.Outcome.Yes);
    expect(await recheck(o.campaign, rpc!.url)).toMatchObject({
      account: HOUSE_METRIC[K.KaminoVaultFeesAtLeast],
      field: "cumulative_perf_fees (token units)",
      recorded: 1_100n,
      reread: 1_100n,
      matches: true,
      consistent: true,
    });
    setHouse(w, { vault: { perf: 1_105n } });
    expect(await recheck(o.campaign, rpc!.url)).toMatchObject({ reread: 1_105n, matches: false, consistent: true });
    setHouse(w, { vault: { perf: 1_095n } });
    expect(await recheck(o.campaign, rpc!.url)).toMatchObject({ reread: 1_095n, matches: false, consistent: false });
  });

  test("kind 18: the burned total the program recorded; an account that no longer reads is a null, never a guess", async () => {
    const target = REAL.burned * 2n;
    const { w, o } = await resolved(K.HubBurnedAtLeast, target, (w) => setHouse(w, { burned: target }));
    expect(await recheck(o.campaign, rpc!.url)).toMatchObject({
      field: "total_hub_burned",
      recorded: target,
      reread: target,
      matches: true,
      consistent: true,
    });
    setHouse(w, { burned: target + 1n });
    expect(await recheck(o.campaign, rpc!.url)).toMatchObject({ matches: false, consistent: true });
    w.client.svm.setAccount({
      ...w.client.svm.getAccount(HOUSE_METRIC[K.HubBurnedAtLeast]!),
      programAddress: P.SPL_TOKEN_PROGRAM_ID,
    } as never);
    expect(await recheck(o.campaign, rpc!.url)).toMatchObject({ reread: null, matches: null, consistent: null });
  });
});

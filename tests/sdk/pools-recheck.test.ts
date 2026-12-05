/**
 * Purpose: `recheck` for kinds 11 (`DammV2FeesAtLeast`), 13 (`ClmmFeesAtLeast`) and 14 (`DbcGraduatedWithin`): each campaign is opened by
 *          the house on the REAL captured pool, resolved by the binary in LiteSVM, and re-read through a local RPC: the counter
 *          the program recorded, equal right after (a counter that only grows may be higher later, still consistent, never
 *          lower), and kind 14's quote reserve with the stamp against the window (consistent while the stamp lies in the window
 *          exactly when the campaign is YES). Needs the SBF build (the devnet one). Filter: `bun test tests/ -t "recheck of kinds 11"`.
 * Version: 0.1.0
 * Sprint:  54 (lane qw)
 */
import { afterEach, describe, expect, test } from "bun:test";

import { recheck } from "@brot/sdk/read";
import { buildResolveCampaign } from "@brot/sdk/tx";

import { readCampaign } from "../brot/flows";
import * as P from "../brot/program";
import { clockAt } from "../brot/questions-clock-kit";
import { bake } from "../brot/questions-clock-settle";
import { METRIC, poolsWorld, REAL, setPools, type PoolsWorld } from "../brot/questions-pools-kit";
import { openedPool } from "../brot/questions-pools-open";
import { expectOk, now, send } from "../brot/setup";
import { startFakeRpc, type FakeRpc } from "./fake-rpc";

const K = P.ReaderKind;
let rpc: FakeRpc | null = null;
afterEach(() => rpc?.close());

const after = (w: PoolsWorld, deadlineAt: bigint) => {
  const c = w.client.svm.getClock();
  clockAt(w, { slot: c.slot, epoch: c.epoch, unix: deadlineAt + 1n });
};

/** Opens by the house, two bakers join, `act` moves the pool, the campaign is resolved (a YES at once, a NO after the deadline), a local RPC serves the world. */
async function resolved(
  kind: number,
  target: bigint,
  act: (w: PoolsWorld) => void,
  deadline?: (w: PoolsWorld) => bigint,
  late = false,
) {
  const w = await poolsWorld();
  const deadlineAt = deadline ? deadline(w) : now(w.client) + 7n * P.DAY;
  const o = await openedPool(w, { kind, target, deadlineAt });
  await bake(w, o.campaign, false);
  act(w);
  if (late) after(w, deadlineAt);
  expectOk(await send(w, [buildResolveCampaign({ campaign: o.campaign, metricAccount: METRIC[kind]! })]));
  rpc = startFakeRpc(w);
  return { w, o, k: readCampaign(w, o.campaign) };
}

describe("the recheck of kinds 11, 13 and 14", () => {
  test("kind 11: the protocol fees the program recorded, then more (consistent) or fewer (not)", async () => {
    const target = REAL.dammProtocolA + 17n * P.SOL;
    const { w, o, k } = await resolved(K.DammV2FeesAtLeast, target, (w) => setPools(w, { damm: target }));
    expect(k.outcome).toBe(P.Outcome.Yes);
    expect(await recheck(o.campaign, rpc!.url)).toMatchObject({
      account: METRIC[K.DammV2FeesAtLeast],
      field: "protocol fees (wrapped-SOL side)",
      recorded: target,
      reread: target,
      matches: true,
      consistent: true,
    });
    setPools(w, { damm: target + 5n });
    expect(await recheck(o.campaign, rpc!.url)).toMatchObject({
      reread: target + 5n,
      matches: false,
      consistent: true,
    });
    setPools(w, { damm: target - 5n });
    expect(await recheck(o.campaign, rpc!.url)).toMatchObject({
      reread: target - 5n,
      matches: false,
      consistent: false,
    });
  });

  test("kind 13: the fee total the program recorded; a pool that no longer reads is a null, never a guess", async () => {
    const target = REAL.clmmFees0 + 300n * P.SOL;
    const { w, o } = await resolved(K.ClmmFeesAtLeast, target, (w) => setPools(w, { clmm: target }));
    expect(await recheck(o.campaign, rpc!.url)).toMatchObject({
      field: "total fees (wrapped-SOL side)",
      recorded: target,
      reread: target,
      matches: true,
      consistent: true,
    });
    setPools(w, { clmm: target + 1n });
    expect(await recheck(o.campaign, rpc!.url)).toMatchObject({ matches: false, consistent: true });
    w.client.svm.setAccount({
      ...w.client.svm.getAccount(METRIC[K.ClmmFeesAtLeast]!),
      programAddress: P.SPL_TOKEN_PROGRAM_ID,
    } as never);
    expect(await recheck(o.campaign, rpc!.url)).toMatchObject({ reread: null, matches: null, consistent: null });
  });

  test("kind 14: a stamp inside the window is consistent with YES, one after it with NO; a curve that never completed with NO", async () => {
    const window = 3_600n;
    const deadline = (w: PoolsWorld) => w.launch + window;
    const inside = await resolved(
      K.DbcGraduatedWithin,
      window,
      (w) => setPools(w, { dbc: { launch: w.launch, graduatedAt: w.launch + 60n } }),
      deadline,
    );
    expect(inside.k.outcome).toBe(P.Outcome.Yes);
    const yes = await recheck(inside.o.campaign, rpc!.url);
    expect(yes).toMatchObject({ field: "quote_reserve", matches: true, consistent: true });
    expect(yes.note).toContain("the curve completed at");
    // The curve's stamp moved outside the window afterwards: no longer what a YES needs.
    setPools(inside.w, { dbc: { launch: inside.w.launch, graduatedAt: inside.w.launch + window + 1n } });
    expect(await recheck(inside.o.campaign, rpc!.url)).toMatchObject({ consistent: false });
    rpc!.close();
    const never = await resolved(K.DbcGraduatedWithin, window, () => {}, deadline, true);
    expect(never.k.outcome).toBe(P.Outcome.No);
    const no = await recheck(never.o.campaign, rpc!.url);
    expect(no).toMatchObject({ matches: true, consistent: true });
    expect(no.note).toBe("the curve has not completed");
  });
});

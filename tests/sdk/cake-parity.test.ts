/**
 * Purpose: the SDK's kind 19 reads against the binary, each case fed to both from the same LiteSVM world
 *          (QUESTION-FORMATS-SPEC 1.0.3 sections 3.4, 4.1 and 7.9): `checkJoin` against `user_join_campaign` on a house
 *          demonstration (its operators, the house opener, a team key and the admin refused with `OperatorCannotJoin`,
 *          anyone else accepted) and on question 55's pools (open in E0, locked from E1 − 1's start by the Clock), with
 *          `publicState` reading the same Cake; and the Cake's marks and result as the program wrote them, against the
 *          campaign `resolve_campaign` recorded from it, and `recheck`'s definite answer on it through an RPC. Needs the SBF
 *          build (the devnet one). Filter:
 *          `bun test tests/ -t "kind 19 in the SDK's mirror"`.
 * Version: 0.1.0
 * Sprint:  47 (lane qw: the Cake and kind 19)
 */
import { describe, expect, test } from "bun:test";
import type { Address, KeyPairSigner } from "@solana/kit";

import * as R from "@brot/sdk/read";
import { buildResolveCampaign } from "@brot/sdk/tx";

import type { BrotErrorName } from "../brot/errors";
import { join } from "../brot/flows";
import * as P from "../brot/program";
import { cakeRecordIx, cakeResolveIx, minuteOf, openCake, proofsAt } from "../brot/questions-cake-flow";
import { addressBytes, cakeWorld, Format, Source, type CakeAsk } from "../brot/questions-cake-kit";
import { capturedTotals, clockInEpoch, E, POOL_A, POOL_B, setPool } from "../brot/questions-cake-pools";
import { cakeMarks } from "../brot/questions-cake-read";
import { expectOk, fundedWallet, now, send, type World } from "../brot/setup";
import { startFakeChain } from "../site/fake-chain";

const raw = (w: World, at: Address) => {
  const a = w.client.svm.getAccount(at);
  return a.exists ? { address: at, owner: a.programAddress as string, data: new Uint8Array(a.data) } : null;
};
const chainOf = (w: World) => {
  const c = w.client.svm.getClock();
  return { unixTimestamp: c.unixTimestamp, slot: c.slot, epoch: c.epoch };
};

/** A YES join of one SOL by `who`, to both sides, expecting `expected`; the SDK's view of the campaign as well. */
async function parity(w: World, campaign: Address, who: KeyPairSigner, expected: BrotErrorName | "accepted") {
  const c = R.decodeCampaign(raw(w, campaign)!);
  const metric = raw(w, c.metricAccount as Address)!;
  const sdk = R.checkJoin({
    campaign: c,
    config: R.decodeGlobalConfig(raw(w, await P.configPda())!),
    entry: null,
    metric,
    chain: chainOf(w),
    side: P.Side.Yes,
    amount: P.SOL,
    baker: who.address,
  });
  const sent = await join(w, who, campaign, { side: P.Side.Yes, amount: P.SOL });
  const program = sent.ok ? "accepted" : (R.errorName(sent.code ?? -1) ?? `code ${sent.code}`);
  expect({ program, sdk: sdk.ok ? "accepted" : sdk.refusal.errorName }).toEqual({ program: expected, sdk: expected });
}

const duel = (deadlineAt: bigint, operators?: Address[]): CakeAsk => ({
  format: Format.Duel,
  subjects: [
    { source: Source.PythPrice, group: 0, feed: "SOL" },
    { source: Source.PythPrice, group: 1, feed: "ETH" },
  ],
  deadlineAt: deadlineAt - (deadlineAt % 300n),
  operators,
});

describe("kind 19 in the SDK's mirror", () => {
  test("a house demonstration: its operators, the house opener, a team key and the admin are refused", async () => {
    const w = await cakeWorld();
    const [op1, op2] = [await fundedWallet(w), await fundedWallet(w)];
    const o = await openCake(w, duel(now(w.client) + 7n * P.DAY, [op1.address, op2.address]), "house");
    expectOk(o.sent);
    for (const who of [op1, op2, w.opener, w.team, w.admin]) await parity(w, o.campaign, who, "OperatorCannotJoin");
    await parity(w, o.campaign, await fundedWallet(w), "accepted");
    // Without the baker the preview cannot make that one check, and says so.
    const c = R.decodeCampaign(raw(w, o.campaign)!);
    const config = R.decodeGlobalConfig(raw(w, await P.configPda())!);
    const input = { campaign: c, config, entry: null, metric: raw(w, o.cake)!, chain: chainOf(w) };
    const blind = R.checkJoin({ ...input, side: P.Side.No, amount: P.SOL });
    expect(blind.ok && blind.operatorUnchecked).toBe(true);
  });

  test("question 55's pools: open in E0 and E1 − 2, Closed and refused from E1 − 1's start", async () => {
    const w = await cakeWorld();
    const T = now(w.client) - 40_000n;
    clockInEpoch(w, E, 100_000n, T);
    const [A, B] = [capturedTotals(POOL_A), capturedTotals(POOL_B)];
    setPool(w, POOL_A, E, A.total, A.supply);
    setPool(w, POOL_B, E, B.total, B.supply);
    const aFirst = Buffer.compare(Buffer.from(addressBytes(POOL_A.at)), Buffer.from(addressBytes(POOL_B.at))) < 0;
    const [first, second] = aFirst ? [POOL_A, POOL_B] : [POOL_B, POOL_A];
    const ask: CakeAsk = {
      format: Format.Duel,
      subjects: [
        { source: Source.StakePoolYield, group: 0, pool: first.at },
        { source: Source.StakePoolYield, group: 1, pool: second.at },
      ],
      deadlineAt: T + 650_000n - ((T + 650_000n) % 300n),
      epochStart: E + 1n,
      epochEnd: E + 3n,
      orderDesc: aFirst ? 0 : 1,
    };
    const o = await openCake(w, ask);
    expectOk(o.sent);
    const stateNow = () => {
      const c = R.decodeCampaign(raw(w, o.campaign)!);
      return R.publicState(c, chainOf(w), { cake: R.viewCake(raw(w, o.cake)!) }).closedBecause;
    };
    await parity(w, o.campaign, await fundedWallet(w), "accepted");
    clockInEpoch(w, E + 1n, 10n, T);
    expect(stateNow()).toBe(null);
    await parity(w, o.campaign, await fundedWallet(w), "accepted");
    clockInEpoch(w, E + 2n, 10n, T);
    expect(stateNow()).toBe("epochStarted");
    await parity(w, o.campaign, await fundedWallet(w), "OutcomeKnowable");
  });

  test("a stale baseline: the SDK reads the program's marks, and the result the campaign records from its Cake", async () => {
    const w = await cakeWorld();
    const t0 = now(w.client);
    const o = await openCake(w, duel(t0 + 7n * P.DAY));
    expectOk(o.sent);
    const E8 = 100_000_000n;
    const [sol] = await proofsAt(w, minuteOf(t0), [["pyth-sol-usd-devnet", 100n * E8]], 61n);
    const [eth] = await proofsAt(w, minuteOf(t0), [["pyth-eth-usd-devnet", 3_000n * E8]]);
    expectOk(await send(w, [cakeRecordIx(o.cake, o.campaign, 0, 0b11, [sol!, eth!])]));
    const marks = R.cakeMarks(R.viewCake(raw(w, o.cake)!));
    expect(marks).toEqual(cakeMarks(w, o.cake));
    expect(marks.stale).toBe(R.recordBit(0, "baseline"));
    expect(R.cakeDecision(R.viewCake(raw(w, o.cake)!))).toEqual({ decided: false });
    expectOk(await send(w, [cakeResolveIx(o.cake, o.campaign)]));
    const decision = R.cakeDecision(R.viewCake(raw(w, o.cake)!));
    expectOk(await send(w, [await buildResolveCampaign({ campaign: o.campaign, metricAccount: o.cake })]));
    const c = R.decodeCampaign(raw(w, o.campaign)!);
    expect(decision).toEqual({
      decided: true,
      outcome: c.outcome,
      voidReason: c.voidReason,
      observed: c.observedValue,
      publishTime: c.publishTime,
    });
    expect([c.outcome, c.voidReason]).toEqual([R.Outcome.Void, R.VoidReason.StaleFeed]);
    // `recheck` through an RPC: the Cake's winners, never a value, and a definite `consistent` [ORCH 2026-11-24].
    const chain = startFakeChain(w);
    try {
      const r = await R.recheck(o.campaign, chain.url);
      expect([r.field, r.reread, r.consistent]).toEqual(["winners", 0n, true]);
    } finally {
      chain.close();
    }
    expect(R.cakeAgrees({ ...c, observedValue: 1n }, R.viewCake(raw(w, o.cake)!))).toBe(false);
    expect(R.cakeAgrees(c, null)).toBe(false);
    // The fix round (red team M6): a signer's void agrees with no Cake by construction no more; recheck says null.
    expect(R.cakeAgrees({ ...c, voidReason: R.VoidReason.TeamHouseFailure }, null)).toBe(false);
  });
});

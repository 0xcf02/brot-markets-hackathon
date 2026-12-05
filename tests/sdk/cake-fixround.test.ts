/**
 * Purpose: the SDK's kind 19 fixes of Sprint 47's fix round (lane qw), on a Cake the binary opened in LiteSVM:
 *          `recheck`'s arm treats a signer's void as every kind does and never agrees without a Cake (item 3); the void
 *          `cake_resolve` would record now, a lapsed record window and the 30-day backstop included (item 8); a join's
 *          signed summary names the answer its side backs, from the Cake (item 6); a Cake's creation says "opens next"
 *          only when an opening follows (item 13); and the creation check's refusals for a missing pool, a currency
 *          byte and a feed past the list, as the program's (item 13). Needs the SBF build (the devnet one).
 *          Filter: `bun test tests/ -t "kind 19's fix round in the SDK"`.
 * Version: 0.1.0
 * Sprint:  47 (lane qw, the fix round)
 */
import { beforeAll, describe, expect, test } from "bun:test";
import { generateKeyPairSigner, type Address } from "@solana/kit";

import * as R from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import { getCakeDecoder, getCakeEncoder, type Cake } from "../../packages/sdk/src/idl/generated/accounts";
import { recheckCake } from "../../packages/sdk/src/read/recheck-cake";
import * as P from "../brot/program";
import { openCake } from "../brot/questions-cake-flow";
import { cakeWorld, Format, Source, type CakeAsk } from "../brot/questions-cake-kit";
import { now } from "../brot/setup";
import type { UsdcWorld } from "../brot/usdc-support";

let w: UsdcWorld;
let o: Awaited<ReturnType<typeof openCake>>;
let raw0: { owner: string; data: Uint8Array };
let cake0: Cake;

const onGrid = (t: bigint) => t - (t % 300n);
const duel = (deadlineAt: bigint): CakeAsk => ({
  format: Format.Duel,
  subjects: [
    { source: Source.PythPrice, group: 0, feed: "SOL" },
    { source: Source.PythPrice, group: 1, feed: "ETH" },
  ],
  deadlineAt,
});
/** The Cake's bytes with `patch` applied, through the generated layout (owner kept). */
const asRaw = (patch: Partial<Cake>) => ({
  owner: raw0.owner,
  data: new Uint8Array(getCakeEncoder().encode({ ...cake0, ...patch })),
});
const voided = (voidReason: R.VoidReason) => ({
  outcome: R.Outcome.Void,
  voidReason,
  observedValue: 0n,
  publishTime: 0n,
});
const refusalOf = (run: () => unknown) => {
  try {
    run();
    return "accepted";
  } catch (error) {
    return error instanceof R.BrotRefusal ? error.errorName : `threw ${String(error)}`;
  }
};

/** An account's owner and bytes in the LiteSVM world; it must exist. */
const rawAt = (at: Address) => {
  const a = w.client.svm.getAccount(at);
  if (!a.exists) throw new Error(`no account at ${at}`);
  return { owner: a.programAddress as string, data: new Uint8Array(a.data) };
};

beforeAll(async () => {
  w = await cakeWorld();
  o = await openCake(w, duel(onGrid(now(w.client) + 7n * P.DAY)));
  if (!o.sent.ok) throw new Error("the opening failed");
  raw0 = rawAt(o.cake);
  cake0 = getCakeDecoder().decode(raw0.data);
});

describe("kind 19's fix round in the SDK", () => {
  test("recheck: a signer's void is null as on every kind; a Cake not read never agrees", () => {
    const base = { campaign: o.campaign, kind: R.ReaderKind.CakeAnswer };
    const yes = asRaw({ state: R.CakeState.Resolved, winners: 1, infoAt: 7n });
    const outside = recheckCake(voided(R.VoidReason.TeamOutsideCause), base, o.cake, yes);
    expect([outside.consistent, outside.matches]).toEqual([null, null]);
    expect(outside.note).toBe(
      "voided (TeamOutsideCause) by a signer, not by the Cake: the Cake gives its first answer",
    );
    expect(recheckCake(voided(R.VoidReason.MissedWindow), base, o.cake, yes).consistent).toBe(null);
    const missed = asRaw({ state: R.CakeState.Void, voidReason: R.VoidReason.MissedWindow, infoAt: 0n });
    expect(recheckCake(voided(R.VoidReason.MissedWindow), base, o.cake, missed).consistent).toBe(true);
    const none = recheckCake(voided(R.VoidReason.TeamOutsideCause), base, o.cake, null);
    expect([none.consistent, none.note]).toEqual([null, expect.stringContaining("no Cake reads here")]);
    const said = { outcome: R.Outcome.Yes, voidReason: R.VoidReason.None, observedValue: 1n, publishTime: 7n };
    expect(recheckCake(said, base, o.cake, yes).consistent).toBe(true);
    expect(recheckCake(said, base, o.cake, null).consistent).toBe(false);
    expect(recheckCake(said, base, o.cake, { ...yes, owner: P.SYSTEM_PROGRAM_ID }).consistent).toBe(false);
  });

  test("the void cake_resolve would record now: a lapsed record window, the backstop, the marks", () => {
    const { opensAt, deadlineAt } = cake0.content;
    const grace = BigInt(cake0.priceGraceSecs);
    expect(R.cakeVoidNow(cake0, opensAt + grace, 0n)).toBe(null);
    expect(R.cakeVoidNow(cake0, opensAt + grace + 1n, 0n)).toBe(R.VoidReason.MissedWindow);
    const baseline = R.recordBit(0, "baseline") | R.recordBit(1, "baseline");
    expect(R.cakeVoidNow({ ...cake0, recorded: baseline }, opensAt + grace + 1n, 0n)).toBe(null);
    expect(R.cakeVoidNow({ ...cake0, recorded: baseline }, deadlineAt + grace + 1n, 0n)).toBe(
      R.VoidReason.MissedWindow,
    );
    const all = baseline | R.recordBit(0, "measure") | R.recordBit(1, "measure");
    expect(R.cakeVoidNow({ ...cake0, recorded: all }, deadlineAt + R.CAKE_RESOLVE_LIMIT_SECS, 0n)).toBe(null);
    expect(R.cakeVoidNow({ ...cake0, recorded: all }, deadlineAt + R.CAKE_RESOLVE_LIMIT_SECS + 1n, 0n)).toBe(
      R.VoidReason.MissedWindow,
    );
    const stale = getCakeDecoder().decode(asRaw({ reserved: Uint8Array.from([1, ...new Array(106).fill(0)]) }).data);
    expect(R.cakeVoidNow(stale, opensAt, 0n)).toBe(R.VoidReason.StaleFeed);
  });

  test("a join's summary names the answer its side backs, from the Cake; never YES or NO", async () => {
    const baker = await generateKeyPairSigner();
    const campaign = R.decodeCampaign(rawAt(o.campaign));
    const join = (side: R.Side) =>
      T.buildJoinCampaign({
        ...{ baker, campaign: o.campaign, metricAccount: o.cake, side, amount: P.SOL },
        ...{ minReturnBps: 0, expectedEntryTotal: 0n, joinIndex: 0 },
      });
    const campaigns = new Map([[o.campaign as string, campaign]]);
    const cakes = new Map([[o.cake as string, getCakeDecoder().decode(raw0.data)]]);
    const said = async (side: R.Side, withCake: boolean) =>
      T.summarizeInstructions([await join(side)], { context: { campaigns, ...(withCake ? { cakes } : {}) } }).items[0]
        .text;
    expect(await said(R.Side.Yes, true)).toContain(`on "SOL" (the question's first answer) with`);
    expect(await said(R.Side.No, true)).toContain(`on "ETH" (the question's second answer) with`);
    expect(await said(R.Side.No, false)).toContain(
      "on the question's second answer (its name is on the campaign's page)",
    );
    for (const side of [R.Side.Yes, R.Side.No]) expect(await said(side, true)).not.toMatch(/\bon (YES|NO)\b/);
  });

  test("the landing check looks 60 s on, at 200 ms a slot, into the next epoch once its first slot is reached", () => {
    const schedule = {
      slotsPerEpoch: 8_192n,
      leaderScheduleSlotOffset: 8_192n,
      warmup: false,
      firstNormalEpoch: 0n,
      firstNormalSlot: 0n,
    };
    const pace = { epochStartTimestamp: 0n, epochSchedule: schedule };
    const at = (slot: bigint) => ({ unixTimestamp: 1_000n, slot, epoch: 10n });
    expect(T.laterChain(at(11n * 8_192n - 301n), pace)).toEqual({
      unixTimestamp: 1_060n,
      slot: 11n * 8_192n - 1n,
      epoch: 10n,
    });
    expect(T.laterChain(at(11n * 8_192n - 300n), pace).epoch).toBe(11n);
    expect(T.laterChain(at(11n * 8_192n - 300n), undefined).epoch).toBe(10n);
  });

  test("a Cake's creation says it is opened next only when an opening follows in the transaction", async () => {
    const payer = await generateKeyPairSigner();
    const campaign = await P.campaignPda(9_047n);
    const subjects = [
      { source: R.SubjectSource.PythPrice, group: 0, feedIndex: 3 },
      { source: R.SubjectSource.PythPrice, group: 1, feedIndex: 1 },
    ];
    const ask = { format: R.Format.Duel, subjects, deadlineAt: onGrid(now(w.client) + 7n * P.DAY) };
    const create = await T.buildCakeCreate({ payer, campaign, ask });
    const text = T.summarizeInstructions([create], { context: { cluster: "devnet" } }).items[0].text;
    expect(text).toContain("that no later instruction of this transaction opens");
    expect(text).not.toContain("opens next");
    expect(text).toContain("side A's change in % against side B's, from the opening to the deadline");
  });

  test("the creation check refuses a missing pool, a currency byte and a feed past the list as the program does", async () => {
    const config = R.decodeGlobalConfig(rawAt(await P.configPda()));
    const c = w.client.svm.getClock();
    const chain = { unixTimestamp: c.unixTimestamp, slot: c.slot, epoch: c.epoch };
    const ask = (q: Partial<R.CakeQuestion>): R.CakeQuestion => ({
      format: R.Format.Duel,
      subjects: [
        { source: R.SubjectSource.PythPrice, group: 0, feedIndex: 3 },
        { source: R.SubjectSource.PythPrice, group: 1, feedIndex: 1 },
      ],
      deadlineAt: onGrid(chain.unixTimestamp + 7n * P.DAY),
      ...q,
    });
    const check = (q: R.CakeQuestion, pools: (R.RawAccount | null)[] = []) =>
      refusalOf(() => R.checkCakeCreate({ question: q, config, chain, cluster: "devnet", pools }));
    expect(check(ask({}))).not.toMatch(/^threw/);
    expect(check(ask({ currency: 7 }))).toBe("CurrencyUnknown");
    const price = (feedIndex: number, group: number) => ({ source: R.SubjectSource.PythPrice, group, feedIndex });
    expect(check(ask({ subjects: [price(3, 0), price(40, 1)] }))).toBe("FeedNotOnList");
    const pool = (group: number, at: Address) => ({ source: R.SubjectSource.StakePoolYield, group, pool: at });
    const [a, b] = [P.SOL_USD_ACCOUNT, P.BTC_USD_ACCOUNT].sort() as [Address, Address];
    const pools = ask({ subjects: [pool(0, a), pool(1, b)], epochStart: chain.epoch + 1n, epochEnd: chain.epoch + 3n });
    expect(check(pools, [null, null])).toBe("ReaderWrongOwner");
  });
});

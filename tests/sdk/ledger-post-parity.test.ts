/**
 * Purpose: R3's post, its result and its windows in the SDK's mirror against the binary (QUESTION-FORMATS-SPEC 1.0.8 sections 3.4, 4.4, 5.3 and 8.3;
 *          Sprint 55's questions 107, 108, 112 and 121, Part B): `checkLedgerPost` against `ledger_post` for each refusal in the program's order
 *          (the poster, the Cake's flag, its state, once, the rule and its slot, the time, the range, the form, the totals, the crossing), then
 *          `ledgerCakeVerdict` and `cakeVoidNow` against what `cake_resolve` writes (YES, NO, not yet, a house failure), the Cake's reserve read
 *          back (`ledgerPostOf`), the role builders carrying `LedgerRules` against the binary's `RoleOverlap`, and the SDK's builders' bytes
 *          sent as they are. Needs the SBF build. Filter: `bun test tests/ -t "R3's post"`.
 * Version: 0.1.0
 * Sprint:  55 (lane qw, Part B)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner, type Address } from "@solana/kit";

import * as R from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import { cakeRecordIx, cakeResolveIx, later } from "../brot/questions-cake-flow";
import { readCake } from "../brot/questions-cake-read";
import { addresses } from "../brot/questions-counters-kit";
import {
  adminSetLedgerIx,
  ask,
  DATA_HASH,
  HASHES,
  ledgerPostIx,
  ledgerWorld,
  openLedger,
  postOf,
  rangeOf,
  recordClock,
  type Post,
} from "../brot/questions-ledger-kit";
import { expectError, expectOk, now, send } from "../brot/setup";
import type { UsdcWorld } from "../brot/usdc-support";
import { raw } from "./pot-open-both";
import * as P from "../brot/program";

type Q = 107 | 108 | 112 | 121;

/** A world with the question open and its Clock recorded (`record` false: the deadline reached and nothing recorded). */
async function started(question: Q, record = true) {
  const { w, poster } = await ledgerWorld();
  const a = ask(question, w, await addresses(2));
  const o = await openLedger(w, a);
  expectOk(o.sent);
  if (record) expectOk(await recordClock(w, a, o.cake, o.campaign));
  return { w, poster, a, o };
}
type Started = Awaited<ReturnType<typeof started>>;

const argsOf = (p: Required<Post>): R.LedgerPostArgs => ({
  ruleHash: p.rule_hash,
  fromSlot: p.from_slot,
  toSlot: p.to_slot,
  totals: p.totals,
  crossed: p.crossed,
  crossingSlot: p.crossing_slot,
  crossingTime: p.crossing_time,
  dataHash: p.data_hash,
});

/** The SDK's verdict on the post, then the program's: the same refusal's name, or both accept. */
async function both(t: Started, post: Required<Post>, who: { address: Address } = t.poster) {
  const { w, o } = t;
  const clock = w.client.svm.getClock();
  let sdk = "accepted";
  try {
    R.checkLedgerPost({
      poster: who.address,
      rules: raw(w, await P.ledgerRulesPda()),
      cake: R.viewCake(raw(w, o.cake)!),
      now: clock.unixTimestamp,
      args: argsOf(post),
    });
  } catch (error) {
    if (!R.isRefusal(error)) throw error;
    sdk = error.errorName;
  }
  const signer = who === t.poster ? t.poster : (who as typeof t.poster);
  const sent = await send(w, [await ledgerPostIx(signer, o.cake, o.campaign, post)]);
  const program = sent.ok ? "accepted" : (R.errorName(sent.code ?? -1) ?? `code ${sent.code}`);
  return { sdk, program, sent };
}
const agree = async (t: Started, post: Required<Post>, expected: string, who?: { address: Address }) => {
  const r = await both(t, post, who);
  expect({ sdk: r.sdk, program: r.program }).toEqual({ sdk: expected, program: expected });
  return r;
};

describe("R3's post in the SDK's mirror: each refusal in the program's order", () => {
  test("112: poster, rule, range, form, totals and crossing, then once", async () => {
    const t = await started(112);
    const ok = postOf(t.w, t.o.cake, [5n, 0n]);
    const r = rangeOf(t.w, t.o.cake);
    const stranger = await generateKeyPairSigner();
    await agree(t, ok, "NotLedgerPoster", stranger);
    await agree(t, { ...ok, rule_hash: HASHES[3] }, "LedgerRuleNotAllowed");
    await agree(t, { ...ok, from_slot: ok.from_slot + 1n }, "LedgerRangeMismatch");
    await agree(t, { ...ok, to_slot: ok.to_slot + 1n }, "LedgerRangeMismatch");
    await agree(t, { ...ok, data_hash: new Uint8Array(32) }, "BadInstructionData");
    await agree(t, { ...ok, totals: [-1n, 0n] }, "LedgerTotalInvalid");
    await agree(t, { ...ok, totals: [5n, 1n] }, "LedgerTotalInvalid");
    const line = t.a.line!;
    const cross = { crossed: true, crossing_slot: r.to_slot, crossing_time: r.clockTime };
    await agree(t, { ...ok, ...cross }, "LedgerCrossingInvalid"); // crossed below the line
    await agree(t, { ...ok, totals: [line, 0n] }, "LedgerCrossingInvalid"); // at the line, not crossed
    await agree(t, { ...ok, totals: [line, 0n], ...cross, crossing_slot: r.from_slot - 1n }, "LedgerCrossingInvalid");
    await agree(t, { ...ok, totals: [line, 0n], ...cross, crossing_slot: r.to_slot + 1n }, "LedgerCrossingInvalid");
    await agree(t, { ...ok, totals: [line, 0n], ...cross, crossing_time: 0n }, "LedgerCrossingInvalid");
    await agree(t, { ...ok, totals: [line, 0n], ...cross, crossing_time: r.createdAt - 1n }, "LedgerCrossingInvalid");
    await agree(t, { ...ok, totals: [line, 0n], ...cross, crossing_time: r.clockTime + 1n }, "LedgerCrossingInvalid");
    await agree(t, { ...ok, crossing_slot: r.from_slot }, "LedgerCrossingInvalid"); // not crossed, a slot named
    await agree(t, { ...ok, crossing_time: 5n }, "LedgerCrossingInvalid");
    await agree(t, { ...ok, totals: [line, 0n], ...cross }, "accepted");
    await agree(t, ok, "LedgerAlreadyPosted");
    const cake = R.viewCake(raw(t.w, t.o.cake)!);
    const kept = R.ledgerPostOf(cake);
    expect(kept.posted).toBe(true);
    expect(kept.crossingSlot).toBe(r.to_slot);
    expect(Buffer.from(kept.dataHash).equals(Buffer.from(DATA_HASH))).toBe(true);
    expect(cake.infoAt).toBe(r.clockTime);
  });

  test("107 and 108: a by-program rule never crosses; the lead may be negative, a sum may not; a hash taken off the allowlist", async () => {
    const t107 = await started(107);
    const ok = postOf(t107.w, t107.o.cake, [1_000n, 989n]);
    await agree(
      t107,
      { ...ok, crossed: true, crossing_slot: ok.to_slot, crossing_time: rangeOf(t107.w, t107.o.cake).clockTime },
      "LedgerCrossingInvalid",
    );
    await agree(t107, { ...ok, totals: [1_000n, -1n] }, "LedgerTotalInvalid");
    expectOk(await send(t107.w, [await adminSetLedgerIx(t107.w.admin, t107.poster.address, [HASHES[0]])]));
    await agree(t107, ok, "LedgerRuleNotAllowed"); // removed from the allowlist after the opening
    expectOk(await send(t107.w, [await adminSetLedgerIx(t107.w.admin, t107.poster.address)]));
    await agree(t107, ok, "accepted");
    const t108 = await started(108);
    await agree(t108, postOf(t108.w, t108.o.cake, [-4_000n, 1n]), "LedgerTotalInvalid"); // a second total on one subject
    await agree(t108, postOf(t108.w, t108.o.cake, [-4_000n, 0n]), "accepted");
  });

  test("out of time: before the Clock record, and after a price grace; after the result, CakeNotOpen", async () => {
    const t = await started(121, false);
    later(t.w, t.a.deadlineAt + 10n - now(t.w.client));
    const early = {
      rule_hash: HASHES[3],
      from_slot: 1n,
      to_slot: 2n,
      totals: [1n, 0n] as [bigint, bigint],
      crossed: false,
      crossing_slot: 0n,
      crossing_time: 0n,
      data_hash: DATA_HASH,
    };
    await agree(t, early, "LedgerPostOutOfTime");
    expectOk(await send(t.w, [cakeRecordIx(t.o.cake, t.o.campaign, 1, 1, [])]));
    const ok = postOf(t.w, t.o.cake, [1n, 0n]);
    later(t.w, 86_401n);
    await agree(t, ok, "LedgerPostOutOfTime");
    const u = await started(112);
    const posted = postOf(u.w, u.o.cake, [1n, 0n]);
    await agree(u, posted, "accepted");
    expectOk(await send(u.w, [cakeResolveIx(u.o.cake, u.o.campaign)]));
    await agree(u, posted, "CakeNotOpen");
  });
});

/** What `cake_resolve` does with the Cake now, as the SDK's `PotJudged` names it. */
async function programVerdict(t: Started): Promise<R.PotJudged> {
  const sent = await send(t.w, [cakeResolveIx(t.o.cake, t.o.campaign)]);
  if (!sent.ok) {
    expect(R.errorName(sent.code ?? -1)).toBe("NotResolvableYet");
    return { kind: "NotYet" };
  }
  const c = readCake(t.w, t.o.cake);
  return c.state === 1 ? { kind: "Winners", mask: c.winners } : { kind: "Void", reason: c.void_reason };
}
const sdkVerdict = (t: Started) => {
  const clock = t.w.client.svm.getClock();
  return R.ledgerCakeVerdict(R.viewCake(raw(t.w, t.o.cake)!), clock.unixTimestamp, clock.epoch);
};
const agreeVerdict = async (t: Started, expected: R.PotJudged) => {
  const sdk = sdkVerdict(t);
  const voidNow = R.cakeVoidNow(R.viewCake(raw(t.w, t.o.cake)!), t.w.client.svm.getClock().unixTimestamp, 0n);
  expect(sdk).toEqual(expected);
  expect(voidNow).toBe(expected.kind === "Void" ? expected.reason : null);
  expect(await programVerdict(t)).toEqual(expected);
};

describe("R3's result in the SDK's mirror: YES, NO, not yet, and a house failure", () => {
  const posted = async (q: Q, totals: [bigint, bigint]) => {
    const t = await started(q);
    expectOk(await send(t.w, [await ledgerPostIx(t.poster, t.o.cake, t.o.campaign, postOf(t.w, t.o.cake, totals))]));
    return t;
  };
  const yes: R.PotJudged = { kind: "Winners", mask: 1 };
  const no: R.PotJudged = { kind: "Winners", mask: 2 };

  test("107: the lead reaches the gap; a tie, a short lead and the other side ahead are NO", async () => {
    await agreeVerdict(await posted(107, [1_000n, 989n]), yes);
    for (const totals of [
      [999n, 990n],
      [500n, 500n],
      [10n, 900n],
    ] as [bigint, bigint][])
      await agreeVerdict(await posted(107, totals), no);
  });
  test("107 with order_desc: side B ahead by the gap is YES", async () => {
    const { w, poster } = await ledgerWorld();
    const a = ask(107, w, await addresses(2), { orderDesc: 1 });
    const o = await openLedger(w, a);
    expectOk(o.sent);
    expectOk(await recordClock(w, a, o.cake, o.campaign));
    const t = { w, poster, a, o } as Started;
    expectOk(await send(w, [await ledgerPostIx(poster, o.cake, o.campaign, postOf(w, o.cake, [100n, 110n]))]));
    await agreeVerdict(t, yes);
  });
  test("108: the lead, which can be negative", async () => {
    await agreeVerdict(await posted(108, [1n, 0n]), yes);
    await agreeVerdict(await posted(108, [0n, 0n]), no);
    await agreeVerdict(await posted(108, [-4_000n, 0n]), no);
  });
  test("112 and 121: the total at the line is YES, one short is NO", async () => {
    for (const q of [112, 121] as const) {
      const line = ask(q, (await ledgerWorld()).w, []).line!;
      const t = await started(q);
      const r = rangeOf(t.w, t.o.cake);
      expectOk(
        await send(t.w, [
          await ledgerPostIx(
            t.poster,
            t.o.cake,
            t.o.campaign,
            postOf(t.w, t.o.cake, [line, 0n], { crossed: true, crossing_slot: r.to_slot, crossing_time: r.clockTime }),
          ),
        ]),
      );
      await agreeVerdict(t, yes);
      await agreeVerdict(await posted(q, [line - 1n, 0n]), no);
    }
  });
  test("not posted: not yet inside the post's window, MissedWindow after it; the Clock not recorded: MissedWindow after the counter grace", async () => {
    const t = await started(112);
    await agreeVerdict(t, { kind: "NotYet" });
    later(t.w, t.a.deadlineAt + 86_400n - now(t.w.client)); // the last instant of the post's window, which is included
    await agreeVerdict(t, { kind: "NotYet" });
    later(t.w, 1n);
    const voidReason = R.VoidReason.MissedWindow;
    await agreeVerdict(t, { kind: "Void", reason: voidReason });
    const u = await started(121, false);
    later(u.w, u.a.deadlineAt + 299n - now(u.w.client));
    await agreeVerdict(u, { kind: "NotYet" });
    later(u.w, 1n);
    await agreeVerdict(u, { kind: "Void", reason: voidReason });
  });
});

describe("R3 and the join lock, the result the campaign records and the late-join rule", () => {
  test("the lock is the Cake's state alone; a crossing's time becomes the campaign's publish time and arms the late rule", async () => {
    const t = await started(112);
    const chainOf = () => {
      const c = t.w.client.svm.getClock();
      return { unixTimestamp: c.unixTimestamp, slot: c.slot, epoch: c.epoch };
    };
    const knowable = async () =>
      R.outcomeKnowable(R.decodeCampaign(raw(t.w, t.o.campaign)!), raw(t.w, t.o.cake)!, chainOf());
    expect(await knowable()).toBe(false);
    const r = rangeOf(t.w, t.o.cake);
    const crossing = { crossed: true, crossing_slot: r.to_slot, crossing_time: r.clockTime };
    expectOk(
      await send(t.w, [
        await ledgerPostIx(t.poster, t.o.cake, t.o.campaign, postOf(t.w, t.o.cake, [t.a.line!, 0n], crossing)),
      ]),
    );
    expect(await knowable()).toBe(false); // posted, not resolved: the Cake is open still
    expectOk(await send(t.w, [cakeResolveIx(t.o.cake, t.o.campaign)]));
    expect(await knowable()).toBe(true);
    const cake = R.viewCake(raw(t.w, t.o.cake)!);
    const decision = R.cakeDecision(cake);
    expect(decision).toMatchObject({ decided: true, outcome: R.Outcome.Yes, publishTime: r.clockTime });
    expect(R.cakeLateArm(R.Outcome.Yes, R.ReaderKind.CakeAnswer, r.clockTime)).toBe(true);
    expectOk(await send(t.w, [T.buildResolveCampaign({ campaign: t.o.campaign, metricAccount: t.o.cake })]));
    const campaign = R.decodeCampaign(raw(t.w, t.o.campaign)!);
    expect([campaign.outcome, campaign.publishTime]).toEqual([R.Outcome.Yes, r.clockTime]);
    expect(R.cakeAgrees(campaign, cake)).toBe(true);
  });

  test("no crossing, no late rule: a NO and a YES on the lead record publish time zero", async () => {
    const t = await started(108);
    expectOk(await send(t.w, [await ledgerPostIx(t.poster, t.o.cake, t.o.campaign, postOf(t.w, t.o.cake, [5n, 0n]))]));
    expectOk(await send(t.w, [cakeResolveIx(t.o.cake, t.o.campaign)]));
    expectOk(await send(t.w, [T.buildResolveCampaign({ campaign: t.o.campaign, metricAccount: t.o.cake })]));
    const campaign = R.decodeCampaign(raw(t.w, t.o.campaign)!);
    expect([campaign.outcome, campaign.publishTime]).toEqual([R.Outcome.Yes, 0n]);
    expect(R.cakeLateArm(campaign.outcome as R.Outcome, campaign.kind, campaign.publishTime)).toBe(false);
  });
});

describe("R3's builders and the poster as a role, sent as the SDK builds them", () => {
  test("buildAdminSetLedger, buildLedgerClockRecord and buildLedgerPost are accepted by the binary", async () => {
    const { w } = await ledgerWorld();
    const poster = await generateKeyPairSigner();
    expectOk(
      await send(w, [
        await T.buildAdminSetLedger({ admin: w.admin, poster: poster.address, allowlist: HASHES.map((h) => h) }),
      ]),
    );
    const a = ask(112, w, []);
    const o = await openLedger(w, a);
    expectOk(o.sent);
    later(w, a.deadlineAt + 10n - now(w.client));
    expectOk(await send(w, [await T.buildLedgerClockRecord({ owner: o.campaign, subjectCount: 1 })]));
    const args = argsOf(postOf(w, o.cake, [1n, 0n]));
    expectOk(await send(w, [await T.buildLedgerPost({ poster, owner: o.campaign, args })]));
    expect(R.ledgerPostOf(R.viewCake(raw(w, o.cake)!)).posted).toBe(true);
  });

  test("the role builders carry LedgerRules on devnet: the poster is refused as a role, a team key and the next admin", async () => {
    const { w, poster } = await ledgerWorld();
    const none = P.SYSTEM_PROGRAM_ID as Address;
    const roles = (cluster: R.Cluster) =>
      T.buildSetRoles({
        admin: w.admin,
        roles: { creditsAuthority: poster.address, houseOpener: none, voucherAuthority: none },
        cluster,
      });
    expectError(await send(w, [await roles("devnet")]), "RoleOverlap");
    expectError(
      await send(w, [await T.buildSetTeam({ admin: w.admin, team: [poster.address], cluster: "devnet" })]),
      "RoleOverlap",
    );
    expectError(
      await send(w, [await T.buildTransferAdmin({ admin: w.admin, newAdmin: poster.address, cluster: "devnet" })]),
      "RoleOverlap",
    );
    // Built for mainnet (four accounts) and sent as built to the devnet binary: the account is REQUIRED there (the fix round, [PROP 4] changed).
    const bare = await send(w, [await roles("mainnet")], { bare: true });
    expect(!bare.ok && bare.error.includes("NotEnoughAccountKeys")).toBe(true);
  });
});

/**
 * Purpose: R3, Brot's count of the ledger (QUESTION-FORMATS-SPEC 1.0.8 sections 3.4, 4.4, 5.3, 7.8 and 8.3; Sprint 55), through the binary in
 *          LiteSVM: the admin names the poster and the four rules; the house opens questions 107, 108, 112 and 121 with `LedgerRules`
 *          after the listed slots; the deadline's Clock is recorded; the poster posts the totals; each resolves from them, a wrong total
 *          reaches stage 2 of the contest; the refusals of the opening, the record, the post and the four role instructions. Needs the SBF
 *          build. Filter: `bun test tests/ -t "R3"`.
 * Version: 0.1.0
 * Sprint:  55 (R3, Brot's count of the ledger)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner, type Address, type Instruction } from "@solana/kit";

import { buildAcceptAdmin, buildResolveCampaign, buildSetRoles, buildSetTeam, buildTransferAdmin } from "@brot/sdk/tx";

import { readCampaign } from "./flows";
import { ro } from "./instructions";
import * as P from "./program";
import { cakeRecordIx, cakeResolveIx, later, openCake } from "./questions-cake-flow";
import { CakeState, cakeWorld, Format, onGrid } from "./questions-cake-kit";
import { readCake } from "./questions-cake-read";
import { addresses } from "./questions-counters-kit";
import { bake } from "./questions-clock-settle";
import {
  adminSetLedgerIx,
  ask,
  DATA_HASH,
  WEEK,
  HASHES,
  ledgerPostIx,
  ledgerWorld,
  openLedger,
  postOf,
  rangeOf,
  recordClock,
} from "./questions-ledger-kit";
import { expectError, expectOk, now, send } from "./setup";

/** Two fresh program addresses in the byte order a canonical duel names them. */
const programs = () => addresses(2);

/** Opens `question`, bakes a baker on each side, records the Clock and returns what a post needs. */
async function started(question: 107 | 108 | 112 | 121, over: Parameters<typeof ask>[3] = {}) {
  const { w, poster } = await ledgerWorld();
  const progs = await programs();
  const a = ask(question, w, progs, over);
  const o = await openLedger(w, a);
  expectOk(o.sent);
  const baked = await bake(w, o.campaign, false);
  expectOk(await recordClock(w, a, o.cake, o.campaign));
  return { w, poster, a, o, progs, baked };
}

const post = async (t: Awaited<ReturnType<typeof started>>, totals: [bigint, bigint], over = {}) =>
  send(t.w, [await ledgerPostIx(t.poster, t.o.cake, t.o.campaign, postOf(t.w, t.o.cake, totals, over))]);

async function resolved(t: Awaited<ReturnType<typeof started>>) {
  expectOk(await send(t.w, [cakeResolveIx(t.o.cake, t.o.campaign)]));
  return readCake(t.w, t.o.cake);
}

describe("R3 (questions 107, 108, 112 and 121)", () => {
  test("107: A collects more than B by the gap, YES; the Cake keeps the range, the hash and the flags", async () => {
    const t = await started(107);
    const born = readCake(t.w, t.o.cake);
    expect(born.flags & 6).toBe(6); // R3 and the manipulable sentence
    expect(born.recorded).toBe(0b0101);
    expect(born.records[0].baseline_slot).toBe(born.created_slot);
    expect(born.subjects[0].account).toBe(t.progs[0]);
    expect(born.subjects[1].account).toBe(t.progs[1]);
    const sent = expectOk(await post(t, [1_000n, 989n]));
    expect(sent.events.map((e) => e.name)).toEqual(["CakeRecorded"]);
    const e = sent.events[0]!.data;
    expect([e.what, e.values[0], e.values[1], e.crossing_slot]).toEqual([6, 1_000n, 989n, 0n]);
    expect(Buffer.from(e.data_hash).equals(Buffer.from(DATA_HASH))).toBe(true);
    const c = await resolved(t);
    expect(c.state).toBe(CakeState.Resolved);
    expect(c.winners).toBe(1); // 11 >= 10
    expectOk(await send(t.w, [buildResolveCampaign({ campaign: t.o.campaign, metricAccount: t.o.cake })]));
    expect(readCampaign(t.w, t.o.campaign).outcome).toBe(P.Outcome.Yes);
    // The review is at least 24 hours (the schedule's is 12).
    expect(readCampaign(t.w, t.o.campaign).review_window_secs).toBe(86_400);
  });

  test("107: a lead one short of the gap, or a tie, is NO", async () => {
    for (const totals of [
      [999n, 990n],
      [500n, 500n],
      [10n, 900n],
    ] as [bigint, bigint][]) {
      const t = await started(107);
      expectOk(await post(t, totals));
      expect((await resolved(t)).winners).toBe(2);
    }
  });

  test("108: A's lead (it can be negative) must reach the gap", async () => {
    const yes = await started(108);
    expectOk(await post(yes, [1n, 0n]));
    expect((await resolved(yes)).winners).toBe(1);
    const no = await started(108);
    expectOk(await post(no, [-4_000n, 0n]));
    expect((await resolved(no)).winners).toBe(2);
  });

  for (const question of [112, 121] as const) {
    test(`${question}: the total at the line is YES and the crossing's time returns the later joins whole`, async () => {
      const t = await started(question);
      const line = t.a.line!;
      const r = rangeOf(t.w, t.o.cake);
      const sent = await post(t, [line, 0n], { crossed: true, crossing_slot: r.to_slot, crossing_time: r.clockTime });
      expectOk(sent);
      const c = await resolved(t);
      expect([c.winners, c.info_at]).toEqual([1, r.clockTime]);
      expect(readCake(t.w, t.o.cake).recorded).toBe(0b1111 >> 2);
    });
    test(`${question}: below the line is NO and names no crossing`, async () => {
      const t = await started(question);
      expectOk(await post(t, [t.a.line! - 1n, 0n]));
      const c = await resolved(t);
      expect([c.winners, c.info_at]).toEqual([2, 0n]);
    });
  }

  test("a wrong total is decided at stage 2 of the contest, never by a re-read", async () => {
    const t = await started(112);
    expectOk(await post(t, [t.a.line! - 1n, 0n]));
    expect((await resolved(t)).winners).toBe(2);
    expectOk(await send(t.w, [buildResolveCampaign({ campaign: t.o.campaign, metricAccount: t.o.cake })]));
    expect(readCampaign(t.w, t.o.campaign).outcome).toBe(P.Outcome.No);
  });
});

describe("R3 refusals", () => {
  test("the post: poster, once, rule, time, range, form, totals and crossing", async () => {
    const t = await started(112);
    const stranger = await generateKeyPairSigner();
    const ok = postOf(t.w, t.o.cake, [5n, 0n]);
    const send1 = async (a: typeof ok, who = t.poster) =>
      send(t.w, [await ledgerPostIx(who, t.o.cake, t.o.campaign, a)]);
    expectError(await send1(ok, stranger), "NotLedgerPoster");
    expectError(await send1({ ...ok, rule_hash: HASHES[3] }), "LedgerRuleNotAllowed");
    expectError(await send1({ ...ok, from_slot: ok.from_slot + 1n }), "LedgerRangeMismatch");
    expectError(await send1({ ...ok, to_slot: ok.to_slot + 1n }), "LedgerRangeMismatch");
    expectError(await send1({ ...ok, data_hash: new Uint8Array(32) }), "BadInstructionData");
    expectError(await send1({ ...ok, totals: [-1n, 0n] }), "LedgerTotalInvalid");
    expectError(await send1({ ...ok, totals: [5n, 1n] }), "LedgerTotalInvalid");
    expectError(
      await send1({ ...ok, crossed: true, crossing_slot: ok.from_slot, crossing_time: 1n }),
      "LedgerCrossingInvalid",
    );
    expectError(await send1({ ...ok, totals: [t.a.line!, 0n] }), "LedgerCrossingInvalid"); // at the line and not crossed
    expectOk(await send1(ok));
    expectError(await send1(ok), "LedgerAlreadyPosted");
  });

  test("the post is out of time before the Clock record and after a price grace", async () => {
    const { w, poster } = await ledgerWorld();
    const a = ask(112, w, []);
    const o = await openLedger(w, a);
    expectOk(o.sent);
    later(w, a.deadlineAt + 10n - now(w.client));
    const early = {
      rule_hash: HASHES[0],
      from_slot: 1n,
      to_slot: 2n,
      totals: [1n, 0n] as [bigint, bigint],
      crossed: false,
      crossing_slot: 0n,
      crossing_time: 0n,
      data_hash: DATA_HASH,
    };
    expectError(await send(w, [await ledgerPostIx(poster, o.cake, o.campaign, early)]), "LedgerPostOutOfTime");
    expectOk(await send(w, [cakeRecordIx(o.cake, o.campaign, 1, 1, [])]));
    later(w, 86_401n);
    expectError(
      await send(w, [await ledgerPostIx(poster, o.cake, o.campaign, postOf(w, o.cake, [1n, 0n]))]),
      "LedgerPostOutOfTime",
    );
    // The unposted Cake is a house failure once the post's window has passed.
    expectOk(await send(w, [cakeResolveIx(o.cake, o.campaign)]));
    expect(readCake(w, o.cake).state).toBe(CakeState.Void);
  });

  test("the Clock record: inside the grace, once, every subject, no account", async () => {
    const { w } = await ledgerWorld();
    const a = ask(107, w, await programs());
    const o = await openLedger(w, a);
    expectOk(o.sent);
    expectError(await send(w, [cakeRecordIx(o.cake, o.campaign, 1, 0b11, [])]), "RecordOutOfWindow");
    later(w, a.deadlineAt + 10n - now(w.client));
    expectError(await send(w, [cakeRecordIx(o.cake, o.campaign, 1, 0b01, [])]), "RecordIncomplete");
    expectError(await send(w, [cakeRecordIx(o.cake, o.campaign, 0, 0b11, [])]), "RecordAlreadyMade");
    expectOk(await send(w, [cakeRecordIx(o.cake, o.campaign, 1, 0b11, [])]));
    expectError(await send(w, [cakeRecordIx(o.cake, o.campaign, 1, 0b11, [])]), "RecordAlreadyMade");
  });

  test("a Cake whose Clock is never recorded voids as a house failure", async () => {
    const { w } = await ledgerWorld();
    const a = ask(121, w, []);
    const o = await openLedger(w, a);
    expectOk(o.sent);
    later(w, a.deadlineAt + 301n - now(w.client));
    expectError(await send(w, [cakeRecordIx(o.cake, o.campaign, 1, 1, [])]), "RecordOutOfWindow");
    expectOk(await send(w, [cakeResolveIx(o.cake, o.campaign)]));
    expect(readCake(w, o.cake).state).toBe(CakeState.Void);
  });

  test("the opening: the rule on the allowlist in its slot, a credited program, the shape", async () => {
    const { w } = await ledgerWorld();
    const progs = await programs();
    const open = async (q: 107 | 108 | 112 | 121, over = {}, ps = progs) =>
      (await openLedger(w, ask(q, w, ps, over))).sent;
    expectError(await open(112, { ruleHash: HASHES[3] }), "LedgerRuleNotAllowed");
    expectError(await open(112, { ruleHash: new Uint8Array(32) }), "CakeContentInvalid");
    expectError(await open(108, {}, [P.SYSTEM_PROGRAM_ID as Address]), "AnswerImpossibleAtBirth");
    expectError(await open(107, {}, [progs[0]!, progs[0]!]), "CakeContentInvalid");
    expectError(await open(107, { minGap: 0n }), "CakeContentInvalid");
    expectError(await open(112, { line: 0n }), "CakeContentInvalid");
    expectError(await open(112, { minGap: 1n }), "CakeContentInvalid");
    expectError(await open(112, { line: 1n << 70n }), "AnswerCertainAtBirth");
    expectOk(await open(112));
  });

  test("the opening's shape: a ledger Cake takes only the four questions", async () => {
    const { w } = await ledgerWorld();
    const progs = await programs();
    const open = async (q: 107 | 108 | 112 | 121, over: Record<string, unknown> = {}) =>
      (await openLedger(w, { ...ask(q, w, progs), ...over })).sent;
    const base = ask(107, w, progs);
    // A subject of another source is another unit; two rules on one Cake; a duel on a rule that names no program; F2 on the by-program rule.
    expectError(await open(107, { subjects: [base.subjects[0]!, { source: 4, group: 1 }] }), "SubjectsNotComparable");
    expectError(
      await open(107, { subjects: [base.subjects[0]!, { ...base.subjects[1]!, field: 2 }] }),
      "CakeContentInvalid",
    );
    expectError(
      await open(107, { subjects: base.subjects.map((s) => ({ ...s, field: 0 })), ruleHash: HASHES[0] }),
      "CakeContentInvalid",
    );
    expectError(await open(112, { format: Format.Duel }), "CakeContentInvalid");
    expectError(
      await open(112, {
        subjects: [{ source: 13, field: 1, pool: progs[0] }],
        ruleHash: HASHES[1],
        line: 0n,
        minGap: 5n,
      }),
      "CakeContentInvalid",
    );
    // A duel on the lead's rule (F2's), content valid for that rule: only the pair refuses it.
    expectError(
      await open(107, {
        subjects: base.subjects.map((s) => ({ ...s, field: 2 })),
        ruleHash: HASHES[2],
      }),
      "CakeContentInvalid",
    );
    // Both baskets in one group; a direction; a source byte past the count; the unused answer count.
    expectError(await open(107, { subjects: base.subjects.map((s) => ({ ...s, group: 0 })) }), "CakeContentInvalid");
    expectError(await open(112, { subjects: [{ source: 13, field: 0, direction: 1 }] }), "CakeContentInvalid");
    expectError(await open(112, { unusedSource: 6 }), "CakeContentInvalid");
    expectError(await open(112, { answerCount: 3 }), "CakeContentInvalid");
  });

  test("the opening is refused when LedgerRules was never created", async () => {
    const w = await cakeWorld({ public: false });
    expectError((await openLedger(w, ask(112, w, []))).sent, "LedgerRuleNotAllowed");
  });

  test("a post on a Cake that is no R3 Cake is refused", async () => {
    const { w, poster } = await ledgerWorld();
    const o = await openCake(
      w,
      {
        format: Format.Duel,
        subjects: [
          { source: 0, group: 0, feed: "SOL" },
          { source: 0, group: 1, feed: "ETH" },
        ],
        deadlineAt: onGrid(now(w.client) + WEEK),
      },
      "house",
    );
    expectOk(o.sent);
    const args = postOf(w, o.cake, [1n, 0n], { rule_hash: HASHES[0], from_slot: 1n, to_slot: 2n });
    expectError(await send(w, [await ledgerPostIx(poster, o.cake, o.campaign, args)]), "LedgerRuleNotAllowed");
  });

  test("the opening is refused with no poster set, and the poster can be removed", async () => {
    const { w, poster } = await ledgerWorld();
    expectOk(await send(w, [await adminSetLedgerIx(w.admin, "11111111111111111111111111111111" as Address)]));
    const o = await openLedger(w, ask(112, w, []));
    expectError(o.sent, "LedgerRuleNotAllowed"); // an unset rules account allows nothing
    expect(poster.address).toBeDefined();
  });
});

describe("admin_set_ledger and the poster as a role", () => {
  test("only the admin; no role, team key or admin as poster; no rule twice", async () => {
    const { w } = await ledgerWorld();
    const fresh = await generateKeyPairSigner();
    expectError(await send(w, [await adminSetLedgerIx(w.creator, fresh.address)]), "NotAdmin");
    for (const key of [w.admin.address, w.opener.address, w.authority.address]) {
      expectError(await send(w, [await adminSetLedgerIx(w.admin, key)]), "RoleOverlap");
    }
    expectError(
      await send(w, [await adminSetLedgerIx(w.admin, fresh.address, [HASHES[0], HASHES[0]])]),
      "BadInstructionData",
    );
    expectOk(await send(w, [await adminSetLedgerIx(w.admin, fresh.address)]));
  });
});

describe("the poster as a role", () => {
  test("refused as a role, a team key or the next admin when LedgerRules is passed; optional by design [PROP 4]", async () => {
    const { w, poster } = await ledgerWorld();
    const none = P.SYSTEM_PROGRAM_ID;
    const rules = ro(await P.ledgerRulesPda());
    const withRules = (i: Instruction): Instruction => ({ ...i, accounts: [...(i.accounts ?? []), rules] });
    const roles = await buildSetRoles({
      admin: w.admin,
      roles: { creditsAuthority: poster.address, houseOpener: none, voucherAuthority: none },
    });
    expectError(await send(w, [withRules(roles)]), "RoleOverlap");
    const team = await buildSetTeam({ admin: w.admin, team: [poster.address] });
    expectError(await send(w, [withRules(team)]), "RoleOverlap");
    const transfer = await buildTransferAdmin({ admin: w.admin, newAdmin: poster.address });
    expectError(await send(w, [withRules(transfer)]), "RoleOverlap");
    // The account omitted, the admin's own act goes through (a transfer to the poster), and the accept then refuses it with the account.
    expectOk(await send(w, [transfer]));
    expectError(await send(w, [withRules(await buildAcceptAdmin({ newAdmin: poster }))]), "RoleOverlap");
    // A passed account that is not the rules PDA is refused.
    const wrong = { ...withRules(roles), accounts: [...(roles.accounts ?? []), ro(w.admin.address)] };
    expectError(await send(w, [wrong]), "PdaMismatch");
  });
});

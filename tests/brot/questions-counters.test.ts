/**
 * Purpose: questions 56 and 62 on kind 19 (QUESTION-FORMATS-SPEC 1.0.6 sections 3.2, 3.4 and 6.3, Sprint 54), the Cake's subjects
 *          on DAMM v2 and CLMM pools, through the binary in LiteSVM, in SOL and in USDC: the house opens a duel of two pools'
 *          counters in one mint, every baseline read at birth, the measures recorded together inside the grace after the
 *          deadline, the campaign resolved, settled to the close and the Cake released; a CLMM pool beside a DAMM v2 one (62); the
 *          births, records and results the rules refuse. Needs the SBF build. Filter: `bun test tests/ -t "kind 19 counters"`.
 * Version: 0.1.0
 * Sprint:  54 (the Cake's subjects on sources 6 and 8)
 */
import { describe, expect, test } from "bun:test";

import { buildResolveCampaign } from "@brot/sdk/tx";

import { readCampaign } from "./flows";
import * as P from "./program";
import { cakeRecordIx, cakeReleaseIx, cakeResolveIx, later, laterSlot, openCake } from "./questions-cake-flow";
import { CakeState, Format, onGrid, PUBLIC_CAKE, Source, type CakeAsk } from "./questions-cake-kit";
import { capturedTotals, E, POOL_A, setPool } from "./questions-cake-pools";
import { readCake } from "./questions-cake-read";
import { bake } from "./questions-clock-settle";
import { settleHouse } from "./questions-pools-settle";
import { addresses, counterWorld, OPERATORS, setClmm, setDamm, WSOL } from "./questions-counters-kit";
import { defaultFormats } from "./formats-kit";
import * as I from "./instructions";
import { expectError, expectOk, now, send } from "./setup";
import { setRawAccount } from "./readers";

const WEEK = 7n * 86_400n;

/** A world, two DAMM v2 pools counting their SOL side (field 0) at 1,000 and 2,000, and the house's duel on them. */
async function start(
  o: { usdc?: boolean; subjects?: (a: Address[]) => CakeAsk["subjects"]; ask?: Partial<CakeAsk> } = {},
) {
  const w = await counterWorld();
  const [a, b] = await addresses(2);
  setDamm(w, a!, { lpA: 1_000n });
  setDamm(w, b!, { lpA: 2_000n });
  const ask: CakeAsk = {
    format: Format.Duel,
    subjects: [
      { source: Source.DammV2Fees, field: 0, group: 0, pool: a },
      { source: Source.DammV2Fees, field: 0, group: 1, pool: b },
    ],
    deadlineAt: onGrid(now(w.client) + WEEK),
    mint: WSOL,
    operators: OPERATORS,
    usdc: o.usdc,
    ...o.ask,
  };
  return { w, a: a!, b: b!, ask };
}
type Address = import("@solana/kit").Address;

/** The clock at `secs` past the deadline (inside the 300 s counter grace by default). */
function atDeadline(w: Awaited<ReturnType<typeof start>>["w"], ask: CakeAsk, secs = 10n) {
  later(w, ask.deadlineAt + secs - now(w.client));
}

describe("kind 19 counters (questions 56 and 62)", () => {
  for (const usdc of [false, true]) {
    test(`56, pool A's fees grow more than B's, ${usdc ? "USDC" : "SOL"}: opens, records, resolves YES, settles, releases`, async () => {
      const { w, a, b, ask } = await start({ usdc });
      const o = await openCake(w, ask, "house");
      expectOk(o.sent);
      const born = readCake(w, o.cake);
      expect(born.flags & 4).toBe(4); // the manipulable sentence, by rule
      expect(born.recorded).toBe(0b0101); // both baselines were read at birth
      expect(born.records[0].baseline).toBe(1_000n);
      expect(born.records[1].baseline).toBe(2_000n);
      expect(born.subjects[0].account).toBe(a);
      expect(born.subjects[1].account).toBe(b);
      const { bakers, stake, spent } = await bake(w, o.campaign, usdc);
      atDeadline(w, ask);
      setDamm(w, a, { lpA: 1_500n });
      setDamm(w, b, { lpA: 2_100n });
      expectOk(await send(w, [cakeRecordIx(o.cake, o.campaign, 1, 0b11, [a, b])]));
      const recorded = readCake(w, o.cake);
      expect(recorded.recorded).toBe(0b1111);
      expect(recorded.records[0].measure).toBe(1_500n);
      expect(recorded.records[1].measure).toBe(2_100n);
      expectOk(await send(w, [cakeResolveIx(o.cake, o.campaign)]));
      expect(readCake(w, o.cake).state).toBe(CakeState.Resolved);
      expect(readCake(w, o.cake).winners).toBe(1); // 500 against 100: A grew more
      expectOk(await send(w, [buildResolveCampaign({ campaign: o.campaign, metricAccount: o.cake })]));
      expect(readCampaign(w, o.campaign).outcome).toBe(P.Outcome.Yes);
      const settled = await settleHouse(w as never, o.campaign, bakers);
      expect(settled.gone).toBe(true);
      expect(settled.paid[1]).toBe(spent[1]! - stake);
      laterSlot(w);
      expectOk(await send(w, [cakeReleaseIx(o.cake, o.campaign, w.opener.address)]));
    });
  }

  test("the level decides nothing: B holds more but A grew more; a tie in growth is NO", async () => {
    const t = await start();
    const o = await openCake(t.w, t.ask, "house");
    expectOk(o.sent);
    atDeadline(t.w, t.ask);
    setDamm(t.w, t.a, { lpA: 1_100n });
    setDamm(t.w, t.b, { lpA: 2_100n });
    expectOk(await send(t.w, [cakeRecordIx(o.cake, o.campaign, 1, 0b11, [t.a, t.b])]));
    expectOk(await send(t.w, [cakeResolveIx(o.cake, o.campaign)]));
    expect(readCake(t.w, o.cake).winners).toBe(2); // 100 against 100: a tie is NO
  });

  test("62: a DAMM v2 pool against a CLMM pool, both counting wrapped SOL, opens and resolves", async () => {
    const w = await counterWorld();
    const [a, b] = await addresses(2);
    setDamm(w, a!, { lpA: 1_000n });
    setClmm(w, b!, { fees0: 5_000n });
    const ask: CakeAsk = {
      format: Format.Duel,
      subjects: [
        { source: Source.DammV2Fees, field: 0, group: 0, pool: a },
        { source: Source.ClmmFees, field: 0, group: 1, pool: b },
      ],
      deadlineAt: onGrid(now(w.client) + WEEK),
      mint: WSOL,
      operators: OPERATORS,
    };
    const o = await openCake(w, ask, "house");
    expectOk(o.sent);
    atDeadline(w, ask);
    setDamm(w, a!, { lpA: 1_900n });
    setClmm(w, b!, { fees0: 5_300n });
    expectOk(await send(w, [cakeRecordIx(o.cake, o.campaign, 1, 0b11, [a!, b!])]));
    expectOk(await send(w, [cakeResolveIx(o.cake, o.campaign)]));
    expect(readCake(w, o.cake).winners).toBe(1); // 900 against 300
  });

  test("the order of the refusals at birth", async () => {
    const t = await start();
    const open = (over: Partial<CakeAsk>, w = t.w) => openCake(w, { ...t.ask, ...over }, "house");
    // The mint the Cake names must be the one the subject's field counts in.
    expectError((await open({ mint: (await addresses(1))[0]! })).sent, "SubjectsNotComparable");
    // No mint at all: a counter duel names one.
    expectError((await open({ mint: undefined })).sent, "CakeContentInvalid");
    // The older AMM's locked LP (source 7) stays closed.
    expectError(
      (await open({ subjects: t.ask.subjects.map((s) => ({ ...s, source: 7 })) })).sent,
      "CakeContentInvalid",
    );
    // A price beside a counter is another unit.
    expectError(
      (await open({ subjects: [t.ask.subjects[0]!, { source: Source.PythPrice, feed: "SOL", group: 1 }] })).sent,
      "SubjectsNotComparable",
    );
    // A stake pool before a counter is another unit too: the first subject's family decides (the Sprint 54 train's L3).
    setPool(t.w, POOL_A, E, capturedTotals(POOL_A).total, capturedTotals(POOL_A).supply);
    const pool = { source: Source.StakePoolSize, group: 0, pool: POOL_A.at };
    expectError((await open({ subjects: [pool, t.ask.subjects[1]!] })).sent, "SubjectsNotComparable");
    // One counter as F2 is kind 11's question.
    expectError(
      (await open({ format: Format.OverUnder, subjects: [t.ask.subjects[0]!], line: 5n })).sent,
      "DegenerateQuestion",
    );
    // A trio of formats: a duel only (F4 over the same counters is no Cake of this build), both baskets named, nothing past the count.
    const wide = await counterWorld({ formats: 0b111 }); // F4 switched on: the shape refuses it, not the switch
    setDamm(wide, t.a, { lpA: 1_000n });
    setDamm(wide, t.b, { lpA: 2_000n });
    expectError((await open({ format: Format.MultipleChoice }, wide)).sent, "CakeContentInvalid");
    expectError((await open({ subjects: t.ask.subjects.map((s) => ({ ...s, group: 0 })) })).sent, "CakeContentInvalid");
    expectError((await open({ unusedSource: 6 })).sent, "CakeContentInvalid");
    // A field the source does not have.
    expectError((await open({ subjects: t.ask.subjects.map((s) => ({ ...s, field: 4 })) })).sent, "CakeContentInvalid");
    // A feed index on a pool: a counter names none (the one refusal that no later check repeats).
    expectError((await open({ subjects: t.ask.subjects.map((s) => ({ ...s, index: 1 })) })).sent, "CakeContentInvalid");
    // A pool of another owner: the owner is checked before a byte.
    const [stranger] = await addresses(1);
    setRawAccount(t.w.client, stranger!, new Uint8Array(1_112), P.SYSTEM_PROGRAM_ID);
    expectError(
      (await open({ subjects: [{ ...t.ask.subjects[0]!, pool: stranger }, t.ask.subjects[1]!] })).sent,
      "ReaderWrongOwner",
    );
    // A token A counter of a pool that books fees in token B only never moves.
    setDamm(t.w, t.a, { lpA: 1_000n, mode: 1 });
    expectError((await open({})).sent, "AnswerImpossibleAtBirth");
    // A subject's floor of zero refuses it, the house's opening included.
    const bare = await counterWorld();
    const floors = Array.from({ length: 14 }, (_, i) => (i === Source.DammV2Fees ? 0n : 50_000n));
    const section = { ...defaultFormats(), ...PUBLIC_CAKE, formats_enabled: 3, subject_floors_usd: floors };
    expectOk(await send(bare, [await I.setFormatsIx(bare.admin, section)]));
    const [c, d] = await addresses(2);
    setDamm(bare, c!, { lpA: 1n });
    setDamm(bare, d!, { lpA: 1n });
    const subjects = [
      { ...t.ask.subjects[0]!, pool: c },
      { ...t.ask.subjects[1]!, pool: d },
    ];
    expectError((await openCake(bare, { ...t.ask, subjects }, "house")).sent, "SubjectBelowFloor");
  });
});

/**
 * Purpose: `checkCakeCreate`'s counter arm against `cake_create` on kind 19 (QUESTION-FORMATS-SPEC 1.0.6 sections 3.2, 3.4 and 6.3; Sprint 54's
 *          questions 56, 61 and 62, mirrored in Sprint 55): each question fed to the SDK (`R.checkCakeCreate`, from the world's accounts and
 *          clock) and to the program (`cake_create` sent alone, the Cake it writes read back) in one LiteSVM world, the same refusal or both
 *          accepting with the same stored subjects, baselines and content hash. DAMM v2 pools, a CLMM pool and Kamino vaults, in SOL; the shape's
 *          conjuncts, the content's, and each subject's birth rows in the program's order. Needs the SBF build. Filter: `bun test tests/ -t
 *          "counter duels in the SDK"`.
 * Version: 0.1.0
 * Sprint:  55 (lane qw)
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";

import * as R from "@brot/sdk/read";

import { defaultFormats } from "../brot/formats-kit";
import * as I from "../brot/instructions";
import * as P from "../brot/program";
import { cakeCreateIx, Format, onGrid, PUBLIC_CAKE, Source, type CakeAsk } from "../brot/questions-cake-kit";
import { readCake } from "../brot/questions-cake-read";
import {
  addresses,
  counterWorld,
  OPERATORS,
  setClmm,
  setDamm,
  setVault,
  USDC_MAINNET,
  WSOL,
} from "../brot/questions-counters-kit";
import { newId } from "../brot/flows";
import { setRawAccount } from "../brot/readers";
import { expectOk, now, send } from "../brot/setup";
import type { UsdcWorld } from "../brot/usdc-support";
import { raw } from "./pot-open-both";

const WEEK = 7n * 86_400n;

/** The SDK's question for a kit ask: each subject by its source, group, field and pool. */
const questionOf = (a: CakeAsk): R.CakeQuestion => ({
  format: a.format,
  subjects: a.subjects.map((s) => ({
    source: s.source,
    group: s.group ?? 0,
    field: s.field ?? 0,
    feedIndex: s.index ?? 0,
    ...(s.pool ? { pool: s.pool } : {}),
  })),
  deadlineAt: a.deadlineAt,
  epochStart: a.epochStart,
  epochEnd: a.epochEnd,
  orderDesc: (a.orderDesc ?? 0) === 1,
  line: a.line,
  minGap: a.minGap,
  mint: a.mint,
  ruleHash: a.ruleHash,
});

/** The SDK's verdict, then the program's, on `cake_create` of `a` from the same world; the Cake the program wrote when it accepted. */
async function both(w: UsdcWorld, a: CakeAsk) {
  const clock = w.client.svm.getClock();
  const chain = { unixTimestamp: clock.unixTimestamp, slot: clock.slot, epoch: clock.epoch };
  const config = R.decodeGlobalConfig(raw(w, await P.configPda())!);
  let sdk: string;
  let checked: ReturnType<typeof R.checkCakeCreate> | null = null;
  try {
    checked = R.checkCakeCreate({
      question: questionOf(a),
      config,
      chain,
      cluster: "devnet",
      pools: a.subjects.map((s) => (s.pool ? raw(w, s.pool) : null)),
      operators: a.operators ?? [],
    });
    sdk = "accepted";
  } catch (error) {
    if (!R.isRefusal(error)) throw error;
    sdk = error.errorName;
  }
  const campaign = await P.campaignPda(newId());
  const sent = await send(w, [await cakeCreateIx(w.opener, campaign, a)]);
  const program = sent.ok ? "accepted" : (R.errorName(sent.code ?? -1) ?? `code ${sent.code}`);
  return { sdk, program, checked, cake: await P.cakePda(campaign) };
}

/** A world and the pools a case names, ascending by address, each counting what `pool` says. */
async function start(
  n = 2,
  split = 1,
  subject: Partial<CakeAsk["subjects"][number]> = {},
  over: Partial<CakeAsk> = {},
) {
  const w = await counterWorld();
  const pools = await addresses(n);
  for (const p of pools) setDamm(w, p, { lpA: 1_000n, lpB: 1_000n, protocolA: 1_000n });
  const ask: CakeAsk = {
    format: Format.Duel,
    subjects: pools.map((p, i) => ({
      source: Source.DammV2Fees,
      field: 0,
      group: i < split ? 0 : 1,
      pool: p,
      ...subject,
    })),
    deadlineAt: onGrid(now(w.client) + WEEK),
    mint: WSOL,
    operators: OPERATORS,
    ...over,
  };
  return { w, pools, ask };
}

const agree = async (w: UsdcWorld, a: CakeAsk, expected: string) => {
  const r = await both(w, a);
  expect({ sdk: r.sdk, program: r.program }).toEqual({ sdk: expected, program: expected });
  return r;
};

describe("kind 19 counter duels in the SDK's mirror: the shape", () => {
  test("an accepted duel stores the subjects, the fields and the baselines the program stores", async () => {
    const { w, pools, ask } = await start();
    const r = await agree(w, ask, "accepted");
    const born = readCake(w, r.cake);
    expect(r.checked!.baselines).toEqual([born.records[0].baseline, born.records[1].baseline]);
    expect(r.checked!.subjects.map((s) => [s.account, s.group, s.field ?? 0])).toEqual(pools.map((p, i) => [p, i, 0]));
    expect(born.recorded).toBe(R.counterBaselineBits(2));
  });

  const refused: [string, string, (a: CakeAsk) => CakeAsk][] = [
    ["no operator key", "CakeContentInvalid", (a) => ({ ...a, operators: [] })],
    [
      "a subject in group 2",
      "CakeContentInvalid",
      (a) => ({ ...a, subjects: a.subjects.map((s, i) => (i === 1 ? { ...s, group: 2 } : s)) }),
    ],
    [
      "a field past the source's last",
      "CakeContentInvalid",
      (a) => ({ ...a, subjects: a.subjects.map((s) => ({ ...s, field: 4 })) }),
    ],
    ["a feed named", "CakeContentInvalid", (a) => ({ ...a, subjects: a.subjects.map((s) => ({ ...s, index: 1 })) })],
    ["a line", "CakeContentInvalid", (a) => ({ ...a, line: 5n })],
    ["a gap", "CakeContentInvalid", (a) => ({ ...a, minGap: 1n })],
    ["a rule hash", "CakeContentInvalid", (a) => ({ ...a, ruleHash: new Uint8Array(32).fill(7) })],
    ["an epoch start", "CakeContentInvalid", (a) => ({ ...a, epochStart: 1n })],
    ["no mint", "CakeContentInvalid", (a) => ({ ...a, mint: undefined })],
    ["a deadline off the 300 s grid", "CakeContentInvalid", (a) => ({ ...a, deadlineAt: a.deadlineAt + 60n })],
    ["F2 on two counters", "CakeContentInvalid", (a) => ({ ...a, format: Format.OverUnder })],
    ["a mint that is not the counter's", "SubjectsNotComparable", (a) => ({ ...a, mint: USDC_MAINNET })],
    [
      "a price beside a counter",
      "SubjectsNotComparable",
      (a) => ({ ...a, subjects: [a.subjects[0]!, { source: Source.PythPrice, group: 1, feed: "SOL" }] }),
    ],
    [
      "the older AMM (source 7)",
      "CakeContentInvalid",
      (a) => ({ ...a, subjects: a.subjects.map((s) => ({ ...s, source: 7 })) }),
    ],
  ];
  for (const [name, error, change] of refused)
    test(`${name} is ${error}, as the program says`, async () => {
      const { w, ask } = await start();
      await agree(w, change(ask), error);
    });

  test("F2 on one counter is DegenerateQuestion (kind 11 asks it); a basket of six against one is CakeContentInvalid", async () => {
    const one = await start(1, 1, {}, { format: Format.OverUnder });
    await agree(one.w, one.ask, "DegenerateQuestion");
    const six = await start(7, 6);
    await agree(six.w, six.ask, "CakeContentInvalid");
  });

  test("pools out of address order are CakeContentInvalid, a pool twice is too", async () => {
    const { w, ask } = await start();
    await agree(
      w,
      { ...ask, subjects: [ask.subjects[1]!, ask.subjects[0]!].map((s, i) => ({ ...s, group: i })) },
      "CakeContentInvalid",
    );
    await agree(
      w,
      { ...ask, subjects: ask.subjects.map((s, i) => ({ ...s, pool: ask.subjects[0]!.pool, group: i })) },
      "CakeContentInvalid",
    );
  });
});

describe("kind 19 counter duels in the SDK's mirror: each subject at birth", () => {
  const damm =
    (o: Parameters<typeof setDamm>[2], field = 0) =>
    async () => {
      const t = await start(2, 1, { field });
      setDamm(t.w, t.pools[0]!, { lpA: 1_000n, lpB: 1_000n, protocolA: 1_000n, protocolB: 1_000n, ...o });
      return t;
    };
  const rows: [string, string, () => ReturnType<typeof start>][] = [
    ["a token A counter under mode 1", "AnswerImpossibleAtBirth", damm({ mode: 1 })],
    ["a mode past the program's last", "ReaderBadLayout", damm({ mode: 3 })],
    ["a protocol counter of a disabled pool", "AnswerImpossibleAtBirth", damm({ status: 1 }, 2)],
    ["a protocol counter of a pool with no protocol share", "AnswerImpossibleAtBirth", damm({ protocolPercent: 0 }, 2)],
    [
      "a protocol counter of a pool that activates after the deadline",
      "AnswerImpossibleAtBirth",
      damm({ activationType: 1, activationPoint: 9_000_000_000n }, 2),
    ],
    ["a counter above i128::MAX", "MathOverflow", damm({ lpA: 1n << 127n })],
  ];
  for (const [name, error, build] of rows)
    test(`${name} is ${error}`, async () => {
      const t = await build();
      await agree(t.w, t.ask, error);
    });

  test("a LP counter of a disabled pool, or of one that activates after the deadline, is AnswerImpossibleAtBirth (Sprint 55); one with no protocol share opens", async () => {
    const disabled = await damm({ status: 1 })();
    await agree(disabled.w, disabled.ask, "AnswerImpossibleAtBirth");
    const late = await damm({ activationType: 1, activationPoint: 9_000_000_000n })();
    await agree(late.w, late.ask, "AnswerImpossibleAtBirth");
    // A protocol counter needs the share; a LP counter does not ask for it.
    const noShare = await damm({ protocolPercent: 0 })();
    await agree(noShare.w, noShare.ask, "accepted");
  });

  test("a CLMM pool whose swap bit is set is AnswerImpossibleAtBirth, one whose bit is clear opens (Sprint 55)", async () => {
    const w = await counterWorld();
    const [a, b] = await addresses(2);
    for (const p of [a!, b!]) setClmm(w, p, { fees0: 500n, fees1: 700n });
    const duel: CakeAsk = {
      format: Format.Duel,
      subjects: [
        { source: Source.ClmmFees, field: 0, group: 0, pool: a },
        { source: Source.ClmmFees, field: 0, group: 1, pool: b },
      ],
      deadlineAt: onGrid(now(w.client) + WEEK),
      mint: WSOL,
      operators: OPERATORS,
    };
    const fixed = await both(w, duel);
    expect(fixed.sdk).toBe(fixed.program);
    const swap = (at: Address, bit: number) => {
      const account = w.client.svm.getAccount(at);
      if (!account.exists) throw new Error("no pool");
      const data = new Uint8Array(account.data);
      data[389] = bit;
      setRawAccount(w.client, at, data, account.programAddress);
    };
    swap(a!, 1 << 4);
    await agree(w, duel, "AnswerImpossibleAtBirth");
    swap(a!, 0);
    const opened = await both(w, duel);
    expect(opened.sdk).toBe(opened.program);
  });

  test("a pool that does not exist is ReaderWrongOwner; a pool the wrong program owns too; a zero floor is SubjectBelowFloor", async () => {
    const t = await start();
    const [stray] = await addresses(1);
    const swap = (i: number, pool: Address): CakeAsk => ({
      ...t.ask,
      subjects: t.ask.subjects.map((s, j) => (j === i ? { ...s, pool } : s)),
    });
    await agree(t.w, swap(0, stray!), "ReaderWrongOwner");
    setClmm(t.w, stray!, { fees0: 1n }); // a CLMM pool is no DAMM v2 pool: the reader of source 6 refuses its owner
    await agree(t.w, swap(0, stray!), "ReaderWrongOwner");
    const floors = Array.from({ length: 14 }, () => 0n);
    expectOk(
      await send(t.w, [
        await I.setFormatsIx(t.w.admin, {
          ...defaultFormats(),
          ...PUBLIC_CAKE,
          formats_enabled: 3,
          subject_floors_usd: floors,
        }),
      ]),
    );
    await agree(t.w, t.ask, "SubjectBelowFloor");
  });

  test("a CLMM pool counts in its own mint and opens beside a DAMM v2 pool of that mint (question 62)", async () => {
    const w = await counterWorld();
    const [a, b] = await addresses(2);
    setDamm(w, a!, { lpA: 1_000n });
    setClmm(w, b!, { fees0: 500n, fees1: 700n });
    const ask: CakeAsk = {
      format: Format.Duel,
      subjects: [
        { source: Source.DammV2Fees, field: 0, group: 0, pool: a },
        { source: Source.ClmmFees, field: 1, group: 1, pool: b },
      ],
      deadlineAt: onGrid(now(w.client) + WEEK),
      mint: WSOL,
      operators: OPERATORS,
    };
    const r = await both(w, ask);
    expect({ sdk: r.sdk, program: r.program }).toEqual({ sdk: r.program, program: r.program });
    const rr = await both(w, { ...ask, mint: USDC_MAINNET });
    expect(rr.sdk).toBe(rr.program);
  });

  test("a Kamino vault: a performance counter of a vault with no performance fee is AnswerImpossibleAtBirth, a management counter opens", async () => {
    const w = await counterWorld();
    const [a, b] = await addresses(2);
    for (const p of [a!, b!]) setVault(w, p, { mint: WSOL, perfBps: 0n, perf: 1_000n, mgmt: 1_000n });
    const duel = (field: number): CakeAsk => ({
      format: Format.Duel,
      subjects: [
        { source: Source.KaminoVaultFees, field, group: 0, pool: a },
        { source: Source.KaminoVaultFees, field, group: 1, pool: b },
      ],
      deadlineAt: onGrid(now(w.client) + WEEK),
      mint: WSOL,
      operators: OPERATORS,
    });
    await agree(w, duel(0), "AnswerImpossibleAtBirth");
    // Sprint 55: a management counter needs a management fee (bytes 264 to 271); the captured vault holds one, so it opens, and with none it is refused.
    const manage = async (at: Address, bps: bigint) => {
      const account = w.client.svm.getAccount(at);
      if (!account.exists) throw new Error("no vault");
      const data = new Uint8Array(account.data);
      new DataView(data.buffer).setBigUint64(264, bps, true);
      setRawAccount(w.client, at, data, account.programAddress);
    };
    await manage(a!, 100n);
    await manage(b!, 100n);
    await agree(w, duel(1), "accepted");
    await manage(b!, 0n);
    await agree(w, duel(1), "AnswerImpossibleAtBirth");
    await manage(b!, 100n);
    setVault(w, a!, { perfBps: 1_000n });
    setVault(w, b!, { perfBps: 1_000n });
    await agree(w, duel(0), "accepted");
    await agree(w, { ...duel(0), mint: USDC_MAINNET }, "SubjectsNotComparable");
  });
});

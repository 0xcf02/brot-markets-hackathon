/**
 * Purpose: `checkCakeCreate`'s R3 arm against `cake_create` on kind 19 (QUESTION-FORMATS-SPEC 1.0.8 sections 3.4, 6.2, 6.3 and 8.3; Sprint 55's
 *          questions 107, 108, 112 and 121, mirrored in the same sprint's Part B): each question fed to the SDK (`R.checkCakeCreate`, from the
 *          world's accounts and clock, `LedgerRules` read at its PDA) and to the program (`cake_create` sent alone with `LedgerRules` first in
 *          its tail, the Cake it writes read back) in one LiteSVM world: the same refusal, or both accepting with the same stored subjects,
 *          baselines, flags and content hash. The shape's conjuncts, the content's, and each subject at birth, in the program's order. Needs
 *          the SBF build. Filter: `bun test tests/ -t "R3 in the SDK"`.
 * Version: 0.1.0
 * Sprint:  55 (lane qw, Part B)
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";

import * as R from "@brot/sdk/read";

import { newId } from "../brot/flows";
import * as P from "../brot/program";
import { cakeCreateIx, cakeWorld, Format, type CakeAsk, Source } from "../brot/questions-cake-kit";
import { readCake } from "../brot/questions-cake-read";
import { addresses } from "../brot/questions-counters-kit";
import { adminSetLedgerIx, ask, HASHES, ledgerWorld, RULE } from "../brot/questions-ledger-kit";
import { expectOk, send } from "../brot/setup";
import type { UsdcWorld } from "../brot/usdc-support";
import { raw } from "./pot-open-both";

/** The SDK's question for a kit ask: each subject by its source, group, field and program. */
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
  answerCount: a.answerCount,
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
      pools: [],
      ledgerRules: raw(w, await P.ledgerRulesPda()),
    });
    sdk = "accepted";
  } catch (error) {
    if (error instanceof Error && error.name === "NotEnoughAccountKeys") sdk = "NotEnoughAccountKeys";
    else if (R.isRefusal(error)) sdk = error.errorName;
    else throw error;
  }
  const campaign = await P.campaignPda(newId());
  // The tail is the program's own account list: `LedgerRules` first (as the builder passes it, created or not), then the programs.
  const sent = await send(w, [await cakeCreateIx(w.opener, campaign, { ...a, tail: [await P.ledgerRulesPda()] })]);
  const program = sent.ok
    ? "accepted"
    : (R.errorName(sent.code ?? -1) ?? (sent.code === null ? "NotEnoughAccountKeys" : `code ${sent.code}`));
  return { sdk, program, checked, cake: await P.cakePda(campaign), sent };
}

const agree = async (w: UsdcWorld, a: CakeAsk, expected: string) => {
  const r = await both(w, a);
  expect({ sdk: r.sdk, program: r.program }).toEqual({ sdk: expected, program: expected });
  return r;
};

const QUESTIONS = [107, 108, 112, 121] as const;
/** A ledger world, two program addresses in canonical order, and the ask of `question`. */
async function start(question: (typeof QUESTIONS)[number], over: Partial<CakeAsk> = {}) {
  const t = await ledgerWorld();
  const progs = await addresses(2);
  return { ...t, progs, a: ask(question, t.w, progs, over) };
}

describe("R3 in the SDK's mirror of cake_create: the four questions", () => {
  for (const question of QUESTIONS)
    test(`${question}: accepted, with the subjects, the baselines, the flags and the content hash the program writes`, async () => {
      const { w, a, progs } = await start(question);
      const r = await agree(w, a, "accepted");
      const born = readCake(w, r.cake);
      expect(r.checked!.baselines).toEqual([0n, ...(question === 107 ? [0n] : [])].slice(0, a.subjects.length));
      expect(born.records.slice(0, a.subjects.length).map((x: { baseline: bigint }) => x.baseline)).toEqual(
        r.checked!.baselines,
      );
      const named = a.subjects.map((s) => (s.pool ? s.pool : "11111111111111111111111111111111"));
      const stored = r.checked!.subjects.map((s) => [s.account, s.group, s.field ?? 0]);
      expect(stored as unknown[]).toEqual(a.subjects.map((s, i) => [named[i], s.group ?? 0, s.field ?? 0]));
      const program = born.subjects
        .slice(0, a.subjects.length)
        .map((s: { account: string; group: number; field: number }) => [s.account, s.group, s.field]);
      expect(program as unknown[]).toEqual(stored as unknown[]);
      expect(born.flags & 6).toBe(6);
      expect(born.recorded).toBe(R.counterBaselineBits(a.subjects.length));
      const event = r.sent.ok ? r.sent.events.find((e) => e.name === "CakeCreated")!.data : null;
      const counts = { format: a.format, subjectCount: a.subjects.length, answerCount: 2 };
      const hash = R.cakeContentHash(counts, r.checked!.content, r.checked!.subjects);
      expect(Buffer.from(event!.content_hash).equals(Buffer.from(hash))).toBe(true);
      expect(progs.length).toBe(2);
    });

  test("the order flag: a duel may name the other side ahead (order_desc), an F2 may not", async () => {
    const { w, a } = await start(107);
    await agree(w, { ...a, orderDesc: 1 }, "accepted");
    const f2 = await start(112);
    await agree(f2.w, { ...f2.a, orderDesc: 1 }, "CakeContentInvalid");
  });
});

describe("R3 in the SDK's mirror of cake_create: the shape", () => {
  const rows: [string, (typeof QUESTIONS)[number], string, (a: CakeAsk, p: Address[]) => CakeAsk][] = [
    ["three answers", 107, "CakeContentInvalid", (a) => ({ ...a, answerCount: 3 })],
    [
      "a price beside a ledger subject",
      107,
      "SubjectsNotComparable",
      (a) => ({ ...a, subjects: [a.subjects[0]!, { source: Source.PythPrice, group: 1, feed: "SOL" }] }),
    ],
    [
      "two rules in one question",
      107,
      "CakeContentInvalid",
      (a) => ({ ...a, subjects: [a.subjects[0]!, { ...a.subjects[1]!, field: RULE.lead }] }),
    ],
    [
      "a rule slot past the fourth",
      112,
      "CakeContentInvalid",
      (a) => ({ ...a, subjects: [{ ...a.subjects[0]!, field: 4 }] }),
    ],
    [
      "F2 on the by-program rule",
      108,
      "CakeContentInvalid",
      (a) => ({ ...a, subjects: [{ ...a.subjects[0]!, field: 1 }] }),
    ],
    [
      "a duel on the burned-fees rule",
      112,
      "CakeContentInvalid",
      (a, p) => ({
        ...a,
        format: Format.Duel,
        subjects: [
          { ...a.subjects[0]!, group: 0 },
          { ...a.subjects[0]!, group: 1, pool: p[1] },
        ],
      }),
    ],
    [
      "a duel with both subjects on side A",
      107,
      "CakeContentInvalid",
      (a) => ({
        ...a,
        subjects: a.subjects.map((s) => ({ ...s, group: 0 })),
      }),
    ],
    ["a feed named", 112, "CakeContentInvalid", (a) => ({ ...a, subjects: [{ ...a.subjects[0]!, index: 1 }] })],
    [
      "F2 on two subjects",
      112,
      "CakeContentInvalid",
      (a, p) => ({
        ...a,
        subjects: [a.subjects[0]!, { ...a.subjects[0]!, pool: p[1] }],
      }),
    ],
  ];
  for (const [name, question, error, change] of rows)
    test(`${name} is ${error}, as the program says`, async () => {
      const { w, a, progs } = await start(question);
      await agree(w, change(a, progs), error);
    });
});

describe("R3 in the SDK's mirror of cake_create: the content", () => {
  const rows: [string, (typeof QUESTIONS)[number], string, (a: CakeAsk) => CakeAsk][] = [
    ["a gap of zero on a by-program rule", 107, "CakeContentInvalid", (a) => ({ ...a, minGap: 0n })],
    ["a line on a by-program rule", 107, "CakeContentInvalid", (a) => ({ ...a, line: 5n })],
    ["a line of zero on a sum", 112, "CakeContentInvalid", (a) => ({ ...a, line: 0n })],
    ["a gap on a sum", 121, "CakeContentInvalid", (a) => ({ ...a, minGap: 1n })],
    ["a negative line", 112, "CakeContentInvalid", (a) => ({ ...a, line: -5n })],
    ["no rule hash", 112, "CakeContentInvalid", (a) => ({ ...a, ruleHash: new Uint8Array(32) })],
    [
      "a mint",
      112,
      "CakeContentInvalid",
      (a) => ({ ...a, mint: "So11111111111111111111111111111111111111112" as Address }),
    ],
    ["an epoch", 112, "CakeContentInvalid", (a) => ({ ...a, epochStart: 1n })],
    ["a deadline off the 300 s grid", 112, "CakeContentInvalid", (a) => ({ ...a, deadlineAt: a.deadlineAt + 60n })],
    ["a line past u64::MAX", 112, "AnswerCertainAtBirth", (a) => ({ ...a, line: 1n << 64n })],
    ["a gap past u64::MAX", 107, "AnswerCertainAtBirth", (a) => ({ ...a, minGap: 1n << 64n })],
  ];
  for (const [name, question, error, change] of rows)
    test(`${name} is ${error}`, async () => {
      const { w, a } = await start(question);
      await agree(w, change(a), error);
    });

  test("a line of exactly u64::MAX is accepted (it is a reachable bar)", async () => {
    const { w, a } = await start(112);
    await agree(w, { ...a, line: (1n << 64n) - 1n }, "accepted");
  });
});

describe("R3 in the SDK's mirror of cake_create: each subject at birth", () => {
  test("LedgerRules never created is LedgerRuleNotAllowed", async () => {
    const w = await cakeWorld({ public: false });
    const progs = await addresses(2);
    await agree(w, ask(112, w, progs), "LedgerRuleNotAllowed");
  });

  test("a poster unset, a slot empty, another slot's hash: LedgerRuleNotAllowed", async () => {
    const t = await start(112);
    expectOk(await send(t.w, [await adminSetLedgerIx(t.w.admin, "11111111111111111111111111111111" as Address)]));
    await agree(t.w, t.a, "LedgerRuleNotAllowed");
    expectOk(await send(t.w, [await adminSetLedgerIx(t.w.admin, t.poster.address, [HASHES[1]])]));
    await agree(t.w, t.a, "LedgerRuleNotAllowed");
    expectOk(await send(t.w, [await adminSetLedgerIx(t.w.admin, t.poster.address)]));
    await agree(t.w, { ...t.a, ruleHash: HASHES[1] }, "LedgerRuleNotAllowed");
    await agree(t.w, t.a, "accepted");
  });

  test("a program the rule credits nothing is AnswerImpossibleAtBirth; a program account missing is NotEnoughAccountKeys", async () => {
    const { w, a } = await start(108);
    for (const excluded of R.LEDGER_EXCLUDED_PROGRAMS)
      await agree(w, { ...a, subjects: [{ ...a.subjects[0]!, pool: excluded as Address }] }, "AnswerImpossibleAtBirth");
    await agree(w, { ...a, subjects: [{ ...a.subjects[0]!, pool: undefined }] }, "NotEnoughAccountKeys");
  });

  test("a duel's programs out of address order, or one program twice, are CakeContentInvalid", async () => {
    const { w, a } = await start(107);
    const [x, y] = [a.subjects[0]!, a.subjects[1]!];
    await agree(
      w,
      {
        ...a,
        subjects: [
          { ...x, pool: y.pool },
          { ...y, pool: x.pool },
        ],
      },
      "CakeContentInvalid",
    );
    await agree(w, { ...a, subjects: [x, { ...y, pool: x.pool }] }, "CakeContentInvalid");
  });

  test("the program account of a by-program rule need not exist: any address is accepted", async () => {
    const { w, a } = await start(108);
    const [stray] = await addresses(1);
    await agree(w, { ...a, subjects: [{ ...a.subjects[0]!, pool: stray }] }, "accepted");
  });
});

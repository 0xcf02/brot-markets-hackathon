/**
 * Purpose: a kind 19 duel on counters is the house's, with an operator key, in code (QUESTION-FORMATS-SPEC 1.0.6 sections 3.2
 *          and 7.9, rules 1 and 4; Sprint 54's fix round [PROP: the conservative reading, Ronaldo confirms]), and a DAMM v2
 *          counter that can never move is refused at birth by the readers' own checks, through the binary in LiteSVM: a
 *          wallet's duel is refused with the public bits set (no operator: `CakeContentInvalid`; with one: `SourceNotPublic`),
 *          the house's with no operator is refused, the house's with one opens flagged a demonstration and refuses its
 *          operator, the house opener and the team at a join; a mode past the program's, and a protocol counter of a disabled
 *          pool, one with no protocol share or one that activates after the deadline, are refused, and a LP counter of the
 *          same pool still opens (the carried part). Needs the SBF build. Filter: `bun test tests/ -t "counter duels"`.
 * Version: 0.1.0
 * Sprint:  54 (the fix round)
 */
import { describe, expect, test } from "bun:test";

import { join } from "./flows";
import * as P from "./program";
import { openCake } from "./questions-cake-flow";
import { Format, onGrid, Source, type CakeAsk } from "./questions-cake-kit";
import { readCake } from "./questions-cake-read";
import { addresses, counterWorld, OPERATORS, setDamm, USDC_MAINNET, WSOL } from "./questions-counters-kit";
import { expectError, expectOk, fundedWallet, now } from "./setup";

const WEEK = 7n * 86_400n;

/** Two DAMM v2 pools counting field `field`, and the duel on them with the operators `operators`. */
async function start(o: { public?: boolean; field?: number; pool?: Parameters<typeof setDamm>[2] } = {}) {
  const w = await counterWorld({ public: o.public });
  const [a, b] = await addresses(2);
  const field = o.field ?? 0;
  setDamm(w, a!, { lpA: 1_000n, ...o.pool });
  setDamm(w, b!, { lpA: 2_000n });
  const ask: CakeAsk = {
    format: Format.Duel,
    subjects: [
      { source: Source.DammV2Fees, field, group: 0, pool: a },
      { source: Source.DammV2Fees, field, group: 1, pool: b },
    ],
    deadlineAt: onGrid(now(w.client) + WEEK),
    mint: field % 2 === 0 ? WSOL : USDC_MAINNET,
    operators: OPERATORS,
  };
  return { w, a: a!, b: b!, ask };
}

describe("counter duels are the house's, with an operator key", () => {
  test("a wallet's duel is refused with the public bits set: no operator is a bad content, one is the house's alone", async () => {
    const t = await start({ public: true });
    for (const path of ["paid", "credit"] as const) {
      expectError((await openCake(t.w, { ...t.ask, operators: undefined }, path)).sent, "CakeContentInvalid");
      expectError((await openCake(t.w, t.ask, path)).sent, "SourceNotPublic");
    }
  });

  test("the house's duel with no operator key is refused; with one it opens flagged a demonstration", async () => {
    const t = await start();
    expectError((await openCake(t.w, { ...t.ask, operators: undefined }, "house")).sent, "CakeContentInvalid");
    expectError(
      (await openCake(t.w, { ...t.ask, operators: [OPERATORS[1]!, OPERATORS[1]!] }, "house")).sent,
      "CakeContentInvalid",
    );
    const o = await openCake(t.w, t.ask, "house");
    expectOk(o.sent);
    expect(readCake(t.w, o.cake).flags & 5).toBe(5); // manipulable (4) and a house demonstration (1)
  });

  test("the operator, the house opener and the team cannot join it; any other wallet does", async () => {
    const t = await start();
    const operator = await fundedWallet(t.w);
    const o = await openCake(t.w, { ...t.ask, operators: [operator.address, OPERATORS[1]!] }, "house");
    expectOk(o.sent);
    for (const who of [operator, t.w.opener, t.w.team]) {
      expectError(await join(t.w, who, o.campaign, { side: P.Side.Yes, amount: P.SOL }), "OperatorCannotJoin");
    }
    expectOk(await join(t.w, await fundedWallet(t.w), o.campaign, { side: P.Side.No, amount: P.SOL }));
  });
});

describe("counter duels: a counter that can never move is refused at birth by the readers' own checks", () => {
  const open = async (t: Awaited<ReturnType<typeof start>>) => (await openCake(t.w, t.ask, "house")).sent;

  test("a mode the program does not define is ReaderBadLayout, on a token B counter too", async () => {
    expectError(await open(await start({ field: 1, pool: { mode: 3 } })), "ReaderBadLayout");
    expectOk(await open(await start({ field: 1, pool: { mode: 2 } }))); // a defined mode: token B moves
  });

  for (const [name, pool] of [
    ["disabled", { status: 1 }],
    ["with no protocol share", { protocolPercent: 0 }],
    ["activating by time after the deadline", { activationType: 1, activationPoint: 4_000_000_000n }],
  ] as const) {
    test(`a protocol counter of a pool ${name} is AnswerImpossibleAtBirth`, async () => {
      expectError(await open(await start({ field: 2, pool })), "AnswerImpossibleAtBirth");
    });
  }

  test("a protocol counter of a pool that is live opens, and so does a LP counter of one that shares nothing (carried)", async () => {
    expectOk(await open(await start({ field: 2 })));
    expectOk(await open(await start({ field: 0, pool: { protocolPercent: 0 } })));
  });
});

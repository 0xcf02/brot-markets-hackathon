/**
 * Purpose: questions 61 and 70 (QUESTION-FORMATS-SPEC 1.0.6 sections 3.2, 3.4, 6.3 and 6.4, Sprint 54, item 5): the Cake's subjects on
 *          Kamino vaults' cumulative fee counters (source 11), through the binary in LiteSVM. 61 is a duel of two vaults' performance
 *          fees on kind 19; 70 is a multiple choice over five vaults on a pot. The vault is mainnet's first captured `VaultState` EDITED
 *          (it holds no performance fee and a zero counter), so each counter and mint here is a byte this test wrote. The baselines are
 *          read at birth; the measures are recorded together inside the grace; the verdict is the growth. The refusals each carry
 *          their own error. Needs the SBF build. Filter: `bun test tests/ -t "vault counters"`.
 * Version: 0.1.0
 * Sprint:  54 (the Cake's subjects on source 11)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner } from "@solana/kit";

import { cakeRecordIx, cakeResolveIx, later, openCake } from "./questions-cake-flow";
import { CakeState, Format, onGrid, Source, type CakeAsk } from "./questions-cake-kit";
import { readCake } from "./questions-cake-read";
import { addresses, counterWorld, OPERATORS, setVault, WSOL } from "./questions-counters-kit";
import { ask, openPot, PotFormat, potWorld, readPot, ZERO } from "./questions-pot-kit";
import { expectError, expectOk, now, send, setTime } from "./setup";

type Address = import("@solana/kit").Address;
const WEEK = 7n * 86_400n;
const vault = { mint: WSOL, perfBps: 1_000n };

/** A world and two charging vaults (performance counters 1,000 and 2,000) in wrapped SOL, and the house's duel on them. */
async function start(subject: Partial<CakeAsk["subjects"][number]> = {}) {
  const w = await counterWorld();
  const [a, b] = await addresses(2);
  setVault(w, a!, { ...vault, perf: 1_000n });
  setVault(w, b!, { ...vault, perf: 2_000n });
  const ask: CakeAsk = {
    format: Format.Duel,
    subjects: [
      { source: Source.KaminoVaultFees, field: 0, group: 0, pool: a, ...subject },
      { source: Source.KaminoVaultFees, field: 0, group: 1, pool: b, ...subject },
    ],
    deadlineAt: onGrid(now(w.client) + WEEK),
    mint: WSOL,
    operators: OPERATORS,
  };
  return { w, a: a!, b: b!, ask };
}

describe("vault counters (questions 61 and 70)", () => {
  test("61: vault A's performance fees grow more than B's: opens, baselines at birth, records, resolves YES", async () => {
    const { w, a, b, ask } = await start();
    const o = await openCake(w, ask, "house");
    expectOk(o.sent);
    const born = readCake(w, o.cake);
    expect([born.flags & 4, born.recorded, born.records[0].baseline, born.records[1].baseline]).toEqual([
      4,
      0b0101,
      1_000n,
      2_000n,
    ]);
    later(w, ask.deadlineAt + 10n - now(w.client));
    setVault(w, a, { perf: 1_600n }); // +600
    setVault(w, b, { perf: 2_100n }); // +100: the level of B is higher, its growth lower
    expectOk(await send(w, [cakeRecordIx(o.cake, o.campaign, 1, 0b11, [a, b])]));
    expect(readCake(w, o.cake).records[0].measure).toBe(1_600n);
    expectOk(await send(w, [cakeResolveIx(o.cake, o.campaign)]));
    const done = readCake(w, o.cake);
    expect([done.state, done.winners]).toEqual([CakeState.Resolved, 1]);
  });

  test("the management and earned-interest counters open too; the refusals each carry their own error", async () => {
    // A vault that charges no performance fee never moves its performance counter; the other two counters are not held to it.
    const t = await start();
    setVault(t.w, t.a, { perfBps: 0n });
    expectError((await openCake(t.w, t.ask, "house")).sent, "AnswerImpossibleAtBirth");
    for (const field of [1, 2]) {
      const w = await counterWorld();
      const [a, b] = await addresses(2);
      for (const x of [a!, b!]) setVault(w, x, { mint: WSOL, perfBps: 0n, mgmt: 5n, interest: 7n });
      const subjects = [a!, b!].map((pool, g) => ({ source: Source.KaminoVaultFees, field, group: g, pool }));
      expectOk((await openCake(w, { ...t.ask, subjects, deadlineAt: onGrid(now(w.client) + WEEK) }, "house")).sent);
    }
    // A field the vault does not have.
    const fields = await start({ field: 3 });
    expectError((await openCake(fields.w, fields.ask, "house")).sent, "CakeContentInvalid");
    // A vault counting another token than the Cake's mint.
    const other = await start();
    setVault(other.w, other.b, { ...vault, perf: 2_000n, mint: (await addresses(1))[0]! });
    expectError((await openCake(other.w, other.ask, "house")).sent, "SubjectsNotComparable");
  });

  test("70: which of five vaults earns the most (a pot): the greatest growth wins, the last answer is none grew", async () => {
    const w = await potWorld({ formats: 1 << PotFormat.MultipleChoice });
    const pools = await addresses(5);
    for (const pool of pools) setVault(w, pool, { ...vault, perf: 1_000n });
    const operator = (await generateKeyPairSigner()).address;
    const a = ask(w, {
      format: PotFormat.MultipleChoice,
      counters: pools.map((pool) => ({ pool, source: Source.KaminoVaultFees })),
      answerCount: 6,
      operators: [operator, ZERO],
    });
    const at = await openPot(w, a, "house", { extra: pools });
    expectOk(at.sent);
    expect(
      readCake(w, at.cake)
        .records.slice(0, 5)
        .map((r: { baseline: bigint }) => r.baseline),
    ).toEqual(Array(5).fill(1_000n));
    setTime(w.client, (readPot(w, at.pot).deadline_at as bigint) + 30n);
    const growth = [10n, 400n, 400n, 0n, 90n];
    pools.forEach((pool, i) => setVault(w, pool as Address, { perf: 1_000n + growth[i]! }));
    expectOk(await send(w, [cakeRecordIx(at.cake, at.pot, 1, 0b1_1111, pools)]));
    expectOk(await send(w, [cakeResolveIx(at.cake, at.pot)]));
    expect(readCake(w, at.cake).winners).toBe(0b00110); // a tie at the greatest growth: both win
  });
});

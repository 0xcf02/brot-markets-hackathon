/**
 * Purpose: the fix round's bounds of a kind 19 Cake on stake pools at its birth (QUESTION-FORMATS-SPEC 1.0.3 sections
 *          3.2, 4.1, 6.0, 6.3 and 8.2), through the binary in LiteSVM on the captured devnet pools, each with its own
 *          error: F2's line (a yield's certain floor, its ceiling past the verdict's arithmetic, a size basket's
 *          certain lines); pool sizes capped at seven in all, which open, an eighth refused; a pool another program
 *          owns; and a pool Cake's question without its deadline: the same pools and epochs again, with another
 *          deadline inside E1, are `DuplicateQuestion` (amended PROP 2), another E1 another question. Needs the SBF
 *          build (the devnet one). Filter: `bun test tests/ -t "kind 19 pool bounds"`.
 * Version: 0.1.0
 * Sprint:  47 (the fix round: ORCH 2026-11-24, decisions 15 and 19, amended PROP 2; red team M1 and L1)
 */
import { describe, test } from "bun:test";
import { address, type Address } from "@solana/kit";

import { openCake } from "./questions-cake-flow";
import { Format, onGrid, Source, type Subject } from "./questions-cake-kit";
import { capturedTotals, E, morePools, POOL_A, poolWorld, setPool, startOf } from "./questions-cake-pools";
import { expectError, expectOk } from "./setup";

const U64_MAX = 2n ** 64n - 1n;
const size = (p: { at: Address }, group = 0): Subject => ({ source: Source.StakePoolSize, group, pool: p.at });

describe("kind 19 pool bounds", () => {
  test("F2's line at birth: a yield's certain floor and its ceiling, a size basket's certain lines", async () => {
    const { w, order, ask } = await poolWorld();
    const yieldOf = (line: bigint) =>
      ask([{ source: Source.StakePoolYield, pool: POOL_A.at }], { format: Format.OverUnder, line });
    expectError((await openCake(w, yieldOf(-10_000n))).sent, "AnswerCertainAtBirth");
    expectError((await openCake(w, yieldOf(1_000_001n))).sent, "CakeContentInvalid");
    const basket = (line: bigint) =>
      ask(
        order.map((p) => size(p)),
        { format: Format.OverUnder, line },
      );
    expectError((await openCake(w, basket(-2n * U64_MAX))).sent, "AnswerCertainAtBirth");
    expectError((await openCake(w, basket(2n * U64_MAX + 1n))).sent, "AnswerCertainAtBirth");
    expectOk((await openCake(w, yieldOf(1_000_000n))).sent);
    expectOk((await openCake(w, basket(1n - 2n * U64_MAX))).sent);
  });

  test("pool sizes: seven in all open, as F2 and as a 5 + 2 duel; an eighth is CakeContentInvalid", async () => {
    const { w, ask } = await poolWorld();
    const pools = await morePools(w, 8, E);
    const f2 = (n: number) =>
      ask(
        pools.slice(0, n).map((p) => size(p)),
        { format: Format.OverUnder, line: 1n },
      );
    expectError((await openCake(w, f2(8))).sent, "CakeContentInvalid");
    expectOk((await openCake(w, f2(7))).sent);
    const groups = [...pools.slice(0, 5).map((p) => size(p, 0)), ...pools.slice(5, 7).map((p) => size(p, 1))];
    expectOk((await openCake(w, ask(groups))).sent);
  });

  test("a pool another program owns is ReaderWrongOwner at the Cake's birth, before any byte", async () => {
    const { w, order, ask } = await poolWorld();
    const { total, supply } = capturedTotals(POOL_A);
    setPool(w, POOL_A, E, total, supply, address("11111111111111111111111111111111"));
    expectError((await openCake(w, ask(order.map((p, group) => size(p, group))))).sent, "ReaderWrongOwner");
  });

  test("the same pools and epochs with another deadline inside E1 are one question; another E1 is another", async () => {
    const { w, T, order, ask } = await poolWorld();
    const subjects = order.map((p, group): Subject => ({ source: Source.StakePoolYield, group, pool: p.at }));
    const first = ask(subjects);
    expectOk((await openCake(w, first)).sent);
    const later = { ...first, deadlineAt: first.deadlineAt + 3_600n };
    expectError((await openCake(w, later)).sent, "DuplicateQuestion");
    const next = ask(subjects, { epochEnd: E + 4n, deadlineAt: onGrid(startOf(E + 4n, T) + 100_000n) });
    expectOk((await openCake(w, next)).sent);
  });
});

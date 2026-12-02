/**
 * Purpose: the sources a Cake does not read stay closed (QUESTION-FORMATS-SPEC 1.0.6 section 3.2; Sprint 54's fix round, the review's
 *          L1): the older AMM's locked LP (7), Pepper's graduation (9), the Kamino reserve's fees (10, a balance any wallet can lower:
 *          D54-10) and the hub's burns (12) are refused on `cake_create` and on a counter pot, alone and beside a counter, with the
 *          reserve's own captured bytes at the subjects' addresses so a path that read source 10 would find a readable account; and
 *          a wallet is refused a counter pot with the source's public bit SET. Needs the SBF build. Filter:
 *          `bun test tests/ -t "closed counter sources"`.
 * Version: 0.1.0
 * Sprint:  54 (the fix round)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner } from "@solana/kit";

import { openCake } from "./questions-cake-flow";
import { Format, onGrid, Source, type CakeAsk } from "./questions-cake-kit";
import { addresses, counterWorld, OPERATORS, setDamm, WSOL } from "./questions-counters-kit";
import { ask, openPot, PotFormat, potWorld, ZERO } from "./questions-pot-kit";
import { setFixture } from "./readers";
import { expectError, now } from "./setup";

const WEEK = 7n * 86_400n;
const CLOSED = [7, 9, 10, 12];
const COUNTER_BITS = (1 << Source.DammV2Fees) | (1 << Source.ClmmFees) | (1 << Source.KaminoVaultFees);
const FORMATS = (1 << PotFormat.MultipleChoice) | (1 << PotFormat.Ranking);
const REFUSED = [6303, 6308]; // CakeContentInvalid, SubjectsNotComparable
const refused = (sent: { ok: boolean; code?: number | null }) => {
  expect(sent.ok).toBe(false);
  expect(REFUSED).toContain(sent.code as number);
};

describe("closed counter sources on a kind 19 Cake", () => {
  for (const source of CLOSED) {
    test(`source ${source}: refused as both subjects and beside a counter, in either place`, async () => {
      const w = await counterWorld();
      const [a, b] = await addresses(2);
      setDamm(w, a!, { lpA: 1_000n });
      if (source === 10) for (const at of [a!, b!]) setFixture(w.client, "house-kamino-reserve-mainnet", { at });
      else setDamm(w, b!, { lpA: 2_000n });
      const ask: CakeAsk = {
        format: Format.Duel,
        subjects: [],
        deadlineAt: onGrid(now(w.client) + WEEK),
        mint: WSOL,
        operators: OPERATORS,
      };
      const on = (first: number, second: number) => [
        { source: first, field: 0, group: 0, pool: a },
        { source: second, field: 0, group: 1, pool: b },
      ];
      // alone: kind 19 refuses the content itself
      expectError((await openCake(w, { ...ask, subjects: on(source, source) }, "house")).sent, "CakeContentInvalid");
      // beside a counter: a unit that is no counter's (source 7: the closure itself)
      refused((await openCake(w, { ...ask, subjects: on(Source.DammV2Fees, source) }, "house")).sent);
      refused((await openCake(w, { ...ask, subjects: on(source, Source.DammV2Fees) }, "house")).sent);
    });
  }
});

describe("closed counter sources on a pot, and a wallet's counter pot", () => {
  for (const source of CLOSED) {
    test(`source ${source}: F4 and F11 refused as every subject and as the last after counters`, async () => {
      const w = await potWorld({ formats: FORMATS });
      const pools = await addresses(3);
      for (const pool of pools) {
        if (source === 10) setFixture(w.client, "house-kamino-reserve-mainnet", { at: pool });
        else setDamm(w, pool, { lpA: 1_000n });
      }
      const operators = [(await generateKeyPairSigner()).address, ZERO];
      const shapes = [
        { format: PotFormat.MultipleChoice, answerCount: 4 },
        { format: PotFormat.Ranking, answerCount: 6 },
      ];
      for (const shape of shapes) {
        const all = ask(w, { ...shape, operators, counters: pools.map((pool) => ({ pool, source })) });
        expectError((await openPot(w, all, "house", { extra: pools })).sent, "CakeContentInvalid");
        const last = ask(w, {
          ...shape,
          operators,
          counters: pools.map((pool, i) => ({ pool, source: i === 2 ? source : Source.DammV2Fees })),
        });
        refused((await openPot(w, last, "house", { extra: pools })).sent);
      }
    });
  }

  test("a wallet is refused a counter pot with the source's public bit set, with or without an operator key", async () => {
    const w = await potWorld({ formats: FORMATS, sources: COUNTER_BITS });
    const pools = await addresses(3);
    for (const pool of pools) setDamm(w, pool, { lpA: 1_000n });
    const operators = [(await generateKeyPairSigner()).address, ZERO];
    for (const path of ["paid", "credit"] as const) {
      for (const named of [undefined, operators]) {
        const a = ask(w, { counters: pools.map((pool) => ({ pool })), answerCount: 4, operators: named });
        expectError((await openPot(w, a, path, { extra: pools })).sent, "SourceNotPublic");
      }
    }
  });
});

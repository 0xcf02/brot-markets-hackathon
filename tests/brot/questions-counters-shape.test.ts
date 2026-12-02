/**
 * Purpose: every conjunct of the counters' shape checks has a case of its own (QUESTION-FORMATS-SPEC 1.0.6 sections 3.2 and 6.3;
 *          Sprint 54's fix round, the differential's M4): on a kind 19 duel, a subject outside groups 0 and 1, a side above five,
 *          a direction, an `order_desc` past 1, a line, a gap, a rule hash, an epoch, the 300 s deadline grid and the formats
 *          section's `max_subjects`; on a counter pot, an epoch, F11's `order_desc` past 1 and `max_subjects` and `max_answers`;
 *          and the positive case the checks must not refuse: a token B counter of a pool that books fees in B only. Through the
 *          binary in LiteSVM. Needs the SBF build. Filter: `bun test tests/ -t "counter shapes"`.
 * Version: 0.1.0
 * Sprint:  54 (the fix round)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner } from "@solana/kit";

import { defaultFormats } from "./formats-kit";
import * as I from "./instructions";
import { openCake } from "./questions-cake-flow";
import { Format, onGrid, PUBLIC_CAKE, Source, type CakeAsk } from "./questions-cake-kit";
import { addresses, counterWorld, OPERATORS, setDamm, USDC_MAINNET, WSOL } from "./questions-counters-kit";
import { ask, openPot, PotFormat, potWorld, ZERO } from "./questions-pot-kit";
import { expectError, expectOk, now, send } from "./setup";

const WEEK = 7n * 86_400n;
const FORMATS = (1 << PotFormat.MultipleChoice) | (1 << PotFormat.Ranking);

/** A duel of `n` DAMM v2 pools, `split` of them in group 0, as a kind 19 ask; every pool counts 1,000 in field 0. */
async function duel(n: number, split: number, over: Partial<CakeAsk> = {}, field = 0, pool = {}) {
  const w = await counterWorld();
  const pools = await addresses(n);
  for (const p of pools) setDamm(w, p, { lpA: 1_000n, lpB: 1_000n, ...pool });
  const ask: CakeAsk = {
    format: Format.Duel,
    subjects: pools.map((p, i) => ({ source: Source.DammV2Fees, field, group: i < split ? 0 : 1, pool: p })),
    deadlineAt: onGrid(now(w.client) + WEEK),
    mint: field % 2 === 0 ? WSOL : undefined,
    operators: OPERATORS,
    ...over,
  };
  return { w, pools, ask };
}

describe("counter shapes: the kind 19 duel's conjuncts", () => {
  const refuses = async (name: string, build: () => Promise<{ w: any; ask: CakeAsk }>) => {
    test(name, async () => {
      const t = await build();
      expectError((await openCake(t.w, t.ask, "house")).sent, "CakeContentInvalid");
    });
  };
  const named = async (n: number, split: number, over: Partial<CakeAsk>) => {
    const t = await duel(n, split, over);
    return { w: t.w, ask: t.ask };
  };

  refuses("a subject outside groups 0 and 1 is refused", async () => {
    const t = await duel(3, 1);
    t.ask.subjects[2]!.group = 2;
    return { w: t.w, ask: t.ask };
  });
  refuses("a side above five is refused (six against one)", () => named(7, 6, {}));
  refuses("a direction is refused", async () => {
    const t = await duel(2, 1);
    t.ask.subjects[0]!.direction = 1;
    return { w: t.w, ask: t.ask };
  });
  refuses("an order_desc past 1 is refused", () => named(2, 1, { orderDesc: 2 }));
  refuses("a line is refused", () => named(2, 1, { line: 5n }));
  refuses("a gap is refused", () => named(2, 1, { minGap: 1n }));
  refuses("a rule hash is refused", () => named(2, 1, { ruleHash: new Uint8Array(32).fill(7) }));
  refuses("an epoch start is refused", () => named(2, 1, { epochStart: 1n }));
  refuses("an epoch end is refused", () => named(2, 1, { epochEnd: 1n }));
  refuses("a deadline off the 300 s grid is refused", async () => {
    const t = await duel(2, 1);
    return { w: t.w, ask: { ...t.ask, deadlineAt: t.ask.deadlineAt + 60n } };
  });
  test("the formats section's max_subjects holds on a duel: three subjects against a limit of two", async () => {
    const t = await duel(3, 1);
    expectOk(
      await send(t.w, [
        await I.setFormatsIx(t.w.admin, { ...defaultFormats(), ...PUBLIC_CAKE, formats_enabled: 3, max_subjects: 2 }),
      ]),
    );
    expectError((await openCake(t.w, t.ask, "house")).sent, "CakeContentInvalid");
  });

  test("a token B counter of a pool that books fees in B only opens: fields 1 and 3, modes 1 and 2", async () => {
    for (const [field, mode] of [
      [1, 1],
      [3, 1],
      [1, 2],
    ] as const) {
      const t = await duel(2, 1, {}, field, { mode });
      t.ask.mint = USDC_MAINNET;
      expectOk((await openCake(t.w, t.ask, "house")).sent);
    }
  });
});

describe("counter shapes: the pot's conjuncts", () => {
  /** The house's pot of `format` on `n` pools, the formats section as `section` changes it, the ask as `over` does. */
  async function pot(format: number, n: number, over: object = {}, section: object = {}) {
    const w = await potWorld({ formats: FORMATS });
    if (Object.keys(section).length)
      expectOk(
        await send(w, [
          await I.setFormatsIx(w.admin, { ...defaultFormats(), ...PUBLIC_CAKE, formats_enabled: FORMATS, ...section }),
        ]),
      );
    const pools = await addresses(n);
    for (const p of pools) setDamm(w, p, { lpA: 1_000n });
    const operators = [(await generateKeyPairSigner()).address, ZERO];
    const answerCount = format === PotFormat.Ranking ? 6 : n + 1;
    const a = ask(w, { format, answerCount, operators, counters: pools.map((p) => ({ pool: p })), ...over });
    return (await openPot(w, a, "house", { extra: pools })).sent;
  }

  test("an epoch is refused on a counter pot", async () => {
    expectError(await pot(PotFormat.MultipleChoice, 4, { epochStart: 1n }), "CakeContentInvalid");
    expectError(await pot(PotFormat.MultipleChoice, 4, { epochEnd: 1n }), "CakeContentInvalid");
  });
  test("F11's order_desc is 0 or 1: 2 is refused, 1 opens", async () => {
    expectError(await pot(PotFormat.Ranking, 3, { orderDesc: 2 }), "CakeContentInvalid");
    expectOk(await pot(PotFormat.Ranking, 3, { orderDesc: 1 }));
  });
  test("the formats section's max_subjects and max_answers hold: four pools against limits of three, and five answers against four", async () => {
    expectOk(await pot(PotFormat.MultipleChoice, 4));
    expectError(await pot(PotFormat.MultipleChoice, 4, {}, { max_subjects: 3 }), "CakeContentInvalid");
    expectError(await pot(PotFormat.MultipleChoice, 4, {}, { max_answers: 4 }), "CakeContentInvalid");
  });
});

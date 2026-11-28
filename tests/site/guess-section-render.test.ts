/**
 * Purpose: the guess section as it is DRAWN (Sprint 53's fix round, coordinator L7): the model decides every line (tests/site/guess-one-sided.test.ts),
 *          and this renders the component with the site's React to check that it obeys the model: the rule line ("The closest guesses win and
 *          share the pot.") is hidden for a pot that paid or will pay no winner, the winners' count shows only after a split, the picture carries
 *          no band over a pot that paid no winner, and the one-sided line shows once and only when it is set. The component is imported by a
 *          computed path so the root typecheck does not follow it into the site's TSX. Needs no binary.
 *          Filter: `bun test tests/ -t "the guess section drawn"`.
 * Version: 0.1.0
 * Sprint:  53 (lane qw, the fix round)
 */
import { beforeAll, describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";

import { GUESS } from "../../app/features/pot/guess-copy";
import { guessPageModel } from "../../app/features/pot/guess-model";
import { at, cakeOf, OPENS, potOf, UNIT } from "./pot-fixtures";

const site = (path: string) => `${import.meta.dir}/../../app/${path}`;
let draw: (page: unknown, read: unknown) => string;
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ");

beforeAll(async () => {
  const react = await import(site("node_modules/react/index.js"));
  const server = await import(site("node_modules/react-dom/server.node.js"));
  const { GuessSection } = await import(site("features/pot/guess-section.tsx"));
  draw = (page, read) => server.renderToStaticMarkup(react.createElement(GuessSection, { page, read }));
});

const E8 = 100_000_000n;
const RESULT = OPENS + 700_000n;
const cake = (): R.Cake => {
  const base = cakeOf({ format: R.Format.Guess, symbols: ["Crypto.SOL/USD"], answers: 0, state: R.CakeState.Resolved });
  return {
    ...base,
    measured: 120n * E8,
    content: { ...base.content, guessMin: 10n * E8, guessMax: 410n * E8, guessStep: E8, deadlineAt: OPENS + 604_800n },
  };
};
const pot = (status: R.Status, mode: R.PotSettleMode | null, within: bigint): R.Pot => {
  const p = potOf({ money: [], fields: { answerCount: 0, entryCount: 3 } });
  return {
    ...p,
    answerCount: 0,
    entryCount: 3,
    books: { ...p.books, pool: [5n * UNIT, 0n, 0n, 0n, 0n, 0n, 0n, 0n] },
    status,
    resolvedAt: RESULT,
    reviewEndsAt: RESULT + 43_200n,
    finalAt: RESULT + 43_200n,
    guessState: 3,
    ...(mode === null ? {} : { settleMode: mode }),
    guess: { ...p.guess, pass: 1, entriesPassed: 3, stakeWithin: within, radiusConfirmed: 15n * E8 },
  } as R.Pot;
};
const page = (status: R.Status, mode: R.PotSettleMode | null, within: bigint) =>
  guessPageModel({ pot: pot(status, mode, within), cake: cake(), chain: at(RESULT + 100_000n) })!;
const read = {
  guesses: [100n * E8, 118n * E8, 300n * E8],
  winners: 2,
  guessCount: 3,
  state: "confirmed",
  confirmedRadius: 15n * E8,
  final: true,
};
const RULE = "The closest guesses win and share the pot.";
const band = (html: string) => html.includes('opacity="0.12"');

describe("the guess section drawn", () => {
  test("a split shows the rule line, the winners' count and the band; no one-sided line", () => {
    const html = draw(page(R.Status.Settling, R.PotSettleMode.Split, 4n * UNIT), read);
    expect(text(html)).toContain(RULE);
    expect(text(html)).toContain(GUESS.winners(2));
    expect(text(html)).toContain("The closest guesses share the pot.");
    expect(band(html)).toBe(true);
    expect(html).not.toContain('data-testid="guess-one-sided"');
  });

  test("paid one-sided: the rule line, the count and the band are gone and the one line shows once", () => {
    for (const [within, line] of [
      [5n * UNIT, GUESS.oneSided],
      [4n * UNIT, GUESS.nobodyPaid],
    ] as const) {
      const html = draw(page(R.Status.Settled, R.PotSettleMode.OneSided, within), read);
      const said = text(html);
      expect(said).not.toContain(RULE);
      expect(said).not.toMatch(/winning guess|share the pot|\bwon\b/i);
      expect(band(html)).toBe(false);
      expect(said.split(line)).toHaveLength(2);
    }
  });

  test("while it is paid, and before the snapshot with nothing outside: no rule line, no count, no band, and no one-sided line yet", () => {
    for (const html of [
      draw(page(R.Status.Settling, R.PotSettleMode.OneSided, 5n * UNIT), read),
      draw(page(R.Status.InReview, null, 5n * UNIT), read),
    ]) {
      expect(text(html)).not.toContain(RULE);
      expect(text(html)).not.toMatch(/winning guess|share the pot|\bwon\b/i);
      expect(band(html)).toBe(false);
      expect(html).not.toContain('data-testid="guess-one-sided"');
    }
  });

  test("before the snapshot with money outside: the rule line stays, the count waits, and the closest guesses are only 'known'", () => {
    const html = draw(page(R.Status.InReview, null, 4n * UNIT), read);
    expect(text(html)).toContain(RULE);
    expect(text(html)).toContain("The closest guesses are known.");
    expect(text(html).replace(RULE, "")).not.toMatch(/winning guess|share the pot/);
    expect(band(html)).toBe(true);
  });
});

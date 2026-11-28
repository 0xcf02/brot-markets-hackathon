/**
 * Purpose: the typed guess's page after Sprint 53's fixes (the Sprint 52 delta red team L3, L7 and L11): a settled pot nobody entered says
 *          "Nobody placed a guess" (not "the guesses are counted once the result is final") and a refunded one with entries is not "being
 *          counted"; a guess page says its backstop once; the review offers no Sign for a guess it cannot read back from the bytes;
 *          the message's guess is read only from exactly one message with exactly one join; a landed guess goes on to "Add to your
 *          guess"; a closed pot's standing is in the past; the picture's label counts the pot's guesses and says how many are drawn.
 *          Needs no binary. Filter: `bun test tests/ -t "the typed guess after Sprint 53"`.
 * Version: 0.1.0
 * Sprint:  53 (lane qw)
 */
import { beforeAll, describe, expect, test } from "bun:test";
import {
  appendTransactionMessageInstructions,
  compileTransaction,
  createNoopSigner,
  createTransactionMessage,
  generateKeyPairSigner,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  type Instruction,
} from "@solana/kit";

import * as R from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import { GUESS } from "../../app/features/pot/guess-copy";
import { guessPageModel } from "../../app/features/pot/guess-model";
import { potSlots } from "../sdk/pot-pairs";
import { at, cakeOf, OPENS, potOf, UNIT } from "./pot-fixtures";

const E8 = 100_000_000n;
const RESULT = OPENS + 700_000n;
const FINAL = RESULT + 43_200n;

const cake = (): R.Cake => {
  const base = cakeOf({ format: R.Format.Guess, symbols: ["Crypto.SOL/USD"], answers: 0, state: R.CakeState.Resolved });
  return {
    ...base,
    measured: 120n * E8,
    content: { ...base.content, guessMin: 10n * E8, guessMax: 410n * E8, guessStep: E8, deadlineAt: OPENS + 604_800n },
  };
};
const pot = (status: R.Status, over: Partial<R.Pot> = {}): R.Pot => {
  const p = potOf({ money: [], fields: { answerCount: 0, entryCount: 3 } });
  return {
    ...p,
    answerCount: 0,
    entryCount: 3,
    books: { ...p.books, pool: [5n * UNIT, 0n, 0n, 0n, 0n, 0n, 0n, 0n] },
    status,
    resolvedAt: RESULT,
    reviewEndsAt: FINAL,
    finalAt: FINAL,
    guessState: 1,
    guess: { ...p.guess, pass: 1, entriesPassed: 0, radiusConfirmed: 0n },
    ...over,
  } as R.Pot;
};

describe("the typed guess after Sprint 53", () => {
  test("L3: a pot nobody entered, after its snapshot, says nobody guessed; a refunded one with entries is not being counted", () => {
    const chain = at(FINAL + 3_600n);
    const empty = pot(R.Status.Settled, { entryCount: 0, settleMode: R.PotSettleMode.Refund });
    const page = guessPageModel({ pot: empty, cake: cake(), chain })!;
    expect([page.nobody, page.radiusLine]).toEqual([true, GUESS.nobody]);
    // The same pot in review and final, as before.
    const review = guessPageModel({
      pot: pot(R.Status.InReview, { entryCount: 0 }),
      cake: cake(),
      chain: at(FINAL + 60n),
    })!;
    expect([review.nobody, review.radiusLine]).toEqual([true, GUESS.nobody]);
    // A backstop refund with entries: nothing is being counted or waited for any more, and nobody is said to have stayed away.
    const refunded = guessPageModel({
      pot: pot(R.Status.Settling, { settleMode: R.PotSettleMode.Refund }),
      cake: cake(),
      chain,
    })!;
    expect([refunded.nobody, refunded.radiusLine]).toEqual([false, null]);
    expect(JSON.stringify(refunded.radiusLine)).not.toMatch(/counted/);
  });

  test("L7a: the message's guess is read only from exactly one message holding exactly one pot join", async () => {
    const who = await generateKeyPairSigner();
    const a = await potSlots(who.address, 0);
    const b = await potSlots((await generateKeyPairSigner()).address, 0);
    const blockhash = { blockhash: "11111111111111111111111111111111" as never, lastValidBlockHeight: 1n };
    const compiled = (ixs: Instruction[]) =>
      compileTransaction(
        pipe(
          createTransactionMessage({ version: 0 }),
          (m) => setTransactionMessageFeePayerSigner(createNoopSigner(who.address), m),
          (m) => setTransactionMessageLifetimeUsingBlockhash(blockhash, m),
          (m) => appendTransactionMessageInstructions(ixs, m),
        ) as never,
      ) as unknown as { messageBytes: Uint8Array };
    const bytesOf = (ixs: Instruction[]) => compiled(ixs).messageBytes;
    const join = (pot: string, guess: bigint) =>
      T.buildPotJoin({
        baker: who,
        pot: pot as never,
        answer: 0,
        amount: 1_000_000n,
        minReturnBps: 9_000,
        expectedEntryTotal: 0n,
        joinIndex: 0,
        guess,
      });
    const one = bytesOf([await join(a.pot, 120n * E8)]);
    expect(T.guessOfMessage(one)).toBe(120n * E8);
    // Two joins with two guesses: no single guess to say.
    expect(T.guessOfMessage(bytesOf([await join(a.pot, 120n * E8), await join(b.pot, 300n * E8)]))).toBeNull();
    // Three bytes past the message: not exactly one message (`summarizeMessage` refuses them too).
    const padded = new Uint8Array(one.length + 3);
    padded.set(one);
    expect(T.guessOfMessage(padded)).toBeNull();
    expect(T.guessOfMessage(new Uint8Array([1, 2, 3]))).toBeNull();
  });

  const source = (path: string) => Bun.file(`${import.meta.dir}/../../app/features/pot/${path}`).text();
  let panel = "";
  let page = "";
  let strip = "";
  beforeAll(async () => {
    [panel, page, strip] = await Promise.all([
      source("pot-join-panel.tsx"),
      source("pot-page.tsx"),
      source("guess-strip.tsx"),
    ]);
  });

  test("L7b: a guess panel whose bytes name no guess draws a failure and a way back, never Sign; a readable one says the guess read back", async () => {
    const react = await import(`${import.meta.dir}/../../app/node_modules/react/index.js`);
    const server = await import(`${import.meta.dir}/../../app/node_modules/react-dom/server.node.js`);
    const { PotJoinReview } = await import(`${import.meta.dir}/../../app/features/pot/pot-join-review.tsx`);
    const draw = (guess: bigint | null, mine: boolean) =>
      server.renderToStaticMarkup(
        react.createElement(PotJoinReview, {
          shown: { step: "review", answer: 0, wallet: "w", ready: { guess, summary: { lines: ["Join the pot"] } } },
          guess: { mine: mine ? { guess: 1n, text: "1" } : null, show: (v: bigint) => `US$${v / E8}` },
          answerName: "Your answer: A",
          onSign: () => undefined,
          onBack: () => undefined,
        }),
      ) as string;
    const unreadable = draw(null, false);
    expect(unreadable).toContain("pot-review-unreadable");
    expect(unreadable).not.toContain("Sign in wallet");
    expect(unreadable).not.toContain("Your guess:");
    const readable = draw(120n * E8, false);
    expect(readable).toContain("Your guess: US$120");
    expect(readable).toContain("Sign in wallet");
    expect(readable).toContain("Your guess is public and permanent.");
    // The wallet's own guess already placed: the note is not repeated on an addition.
    expect(draw(120n * E8, true)).not.toContain("public and permanent");
  });

  test("L7c: a landed guess goes on to 'Add to your guess' and starts the panel again (by reading; not run in a browser)", () => {
    expect(panel).toContain("onClick={props.guess ? reset : props.onClose}");
    expect(panel).toContain("{props.guess ? GUESS.add : J.another}");
  });

  test("L11 and the backstop: the page says it once; a closed standing is past; the picture's label counts the pot's guesses", () => {
    expect(page).toContain("guess ? null : page.backstopLine");
    expect(strip).toMatch(/GUESS\.pictureLabel\(\s*total,\s*drawn,/);
    expect(GUESS.standingClosed(1, "5 SOL")).toBe("1 guess, 5 SOL was entered");
    expect(GUESS.standingClosed(3, "5 SOL")).toBe("3 guesses, 5 SOL was entered");
    expect(GUESS.pictureLabel(2, 2, "US$10", "US$410")).toBe("Where the guesses lie: 2 guesses from US$10 to US$410");
    expect(GUESS.pictureLabel(2_500, 2_000, "US$10", "US$410")).toBe(
      "Where the guesses lie: 2500 guesses from US$10 to US$410, 2000 of them drawn",
    );
    for (const said of [GUESS.standingClosed(2, "1 SOL"), GUESS.pictureLabel(2, 1, "US$1", "US$2")])
      expect(said).not.toMatch(/market|bet|devnet|long|short|odds|over\/under|dead heat|race|Brot/i);
  });
});

/**
 * Purpose: a typed guess's page as data (QUESTION-FORMATS-SPEC 1.0.6 sections 6.7, 7.2 and 14; Sprint 52): from the pot, its Cake, the chain's
 *          clock and the wallet's own entry, through the SDK's `potPublicState` (its radius view) and the grid the question names: the grid
 *          in the feed's own scale, what may be typed (`parseGuess`: a value off the grid is refused with one short line and a tip, never
 *          rounded; one guess per wallet, so a wallet that has guessed sees its guess and may only add money), the standing, the value
 *          once measured, the radius and the winners in plain words, and the 30-day backstop. Pure, so a test reads it; `null` for any pot
 *          that is not a typed guess's. No figure of what a guess would pay is made here: where the value lands decides it.
 * Version: 0.1.1 (Sprint 54: a pot whose snapshot will be one-sided is told as unpaid before it, not only one with nothing outside; 0.1.0)
 * Sprint:  52 (lane qw); 54
 */
import {
  Currency,
  Format,
  formatUtc,
  guessSnapshotMode,
  onGuessGrid,
  potPublicState,
  PotSettleMode,
  type Cake,
  type ChainTime,
  type GuessGrid,
  type Pot,
  type PotEntry,
  type PotGuessView,
} from "@brot/sdk/read";

import type { Said } from "./copy-open";
import { GUESS } from "./guess-copy";
import { guessAllWithin, moneyText, stateKeyOf } from "./model-parts";
import { targetText } from "./question-new";

export type GuessGridView = GuessGrid & { exponent: number };

/** The question's grid and the feed's scale, or `null` for a Cake that is not a typed guess's. */
export function guessGridOf(cake: Cake): GuessGridView | null {
  if (cake.format !== Format.Guess) return null;
  return {
    min: cake.content.guessMin,
    max: cake.content.guessMax,
    step: cake.content.guessStep,
    // The program writes the feed exponent into the Cake at the opening: nothing here guesses a scale.
    exponent: cake.records[0]!.exponent,
  };
}

/** A value in the feed's scale as people read it ("US$119.2"). */
export const guessText = (value: bigint, exponent: number): string => targetText(value, exponent) ?? value.toString();

/**
 * What was typed as a point of the grid, or the line and tip that say why not (module documentation). The typed number is read in the
 * feed's own scale exactly: trailing zeros past the scale are the same value ("120.000000000" is 120), a value finer than the
 * scale is off the grid (never rounded), and a positive exponent scales the other way (a typed 1200 on an exponent of 2 is 12 raw units).
 */
export function parseGuess(text: string, g: GuessGridView): { value: bigint } | { why: Said } {
  const words = [guessText(g.min, g.exponent), guessText(g.max, g.exponent), guessText(g.step, g.exponent)] as const;
  const m = /^(\d{1,12})(?:\.(\d{1,12}))?$/.exec(text.trim());
  if (!m) return { why: GUESS.format };
  const fraction = m[2] ?? "";
  const digits = BigInt(`${m[1]}${fraction}`);
  // raw = typed x 10^(-exponent); the typed digits carry `fraction.length` decimals.
  const shift = -g.exponent - fraction.length;
  let value: bigint;
  if (shift >= 0) value = digits * 10n ** BigInt(shift);
  else {
    const unit = 10n ** BigInt(-shift);
    if (digits % unit !== 0n) return { why: GUESS.off(...words) };
    value = digits / unit;
  }
  if (value < g.min || value > g.max) return { why: GUESS.range(words[0], words[1]) };
  return onGuessGrid(g, value) ? { value } : { why: GUESS.off(...words) };
}

export type GuessPage = {
  grid: GuessGridView;
  gridLine: Said;
  publicNote: Said;
  paysLine: Said;
  standing: string;
  /** The wallet's one guess and its money, when it has placed it. */
  mine: { guess: bigint; text: string; money: string } | null;
  /** The question is final, resolved, and nobody guessed. */
  nobody: boolean;
  /** The measured value and the confirmed radius, in the feed's units, once there are. */
  measured: bigint | null;
  radius: bigint | null;
  measuredLine: string | null;
  /** The radius pass or the confirmed radius in words, `null` before a result. */
  radiusLine: Said | null;
  backstopLine: string | null;
  /** Set once the pot settled one-sided: no winner was paid, so no "won" and no "share the pot" line stands beside it. */
  oneSided: string | null;
  /** No winner is or will be paid (settled one-sided, or confirmed with nothing outside the radius): no "win and share" line, no count, no band. */
  unpaid: boolean;
  /** The snapshot split the pot among the closest guesses: only then is "N winning guesses" told. */
  shared: boolean;
  open: boolean;
  view: PotGuessView | undefined;
};

/** The page of a typed guess, or `null` for any other pot. */
export function guessPageModel(a: {
  pot: Pot;
  cake: Cake;
  chain: ChainTime;
  entries?: readonly PotEntry[];
}): GuessPage | null {
  const grid = guessGridOf(a.cake);
  if (!grid || a.pot.answerCount !== 0) return null;
  const { pot, chain } = a;
  const usdc = pot.currency === Currency.Usdc;
  const state = potPublicState(pot, chain, {
    cake: { state: a.cake.state, infoAt: a.cake.infoAt, format: a.cake.format },
  });
  const view = state.guess;
  const t = (v: bigint) => guessText(v, grid.exponent);
  const own = (a.entries ?? []).find((e) => e.amount > 0n) ?? null;
  const measured = view && view.phase !== "none" ? a.cake.measured : null;
  const confirmedRadius = view?.confirmed ? view.radius : null;
  // What the snapshot decided (`null` until `pot_finalize`): a one-sided pot paid no winner; a split shares the pot among the closest.
  const mode = state.settleMode;
  // Before it, the snapshot the pot WILL take decides (Sprint 54, the Sprint 53 delta red team's L1): a little money outside the radius
  // settles one-sided too, so "nothing lay outside" is not the test. If the mirror cannot say, only a pot with nothing outside is unpaid.
  const coming = view?.confirmed === true && mode === null ? guessSnapshotMode(a.pot) : null;
  const unpaidSoon =
    coming === null
      ? view?.confirmed === true && mode === null && guessAllWithin(a.pot)
      : coming === PotSettleMode.OneSided;
  const unpaid = mode === PotSettleMode.OneSided || unpaidSoon;
  const shared = mode === PotSettleMode.Split;
  // No band over a pot that paid no winner: it would read as the winners' (fix round, the picture's band).
  const radius = unpaid ? null : confirmedRadius;
  const low = measured !== null && radius !== null ? (measured > radius ? measured - radius : 0n) : null;
  // Past the snapshot (`pot_finalize` ran: Paid or Refunded) no count can run any more and `final` is no longer told by the state, so a
  // pot nobody entered is still "nobody" and a refunded one with entries is not "being counted" (Sprint 53, red team L3).
  const past = state.state === "Paid" || state.state === "Refunded";
  const nobody =
    view !== undefined &&
    (view.final || past) &&
    view.entryCount === 0 &&
    view.phase !== "confirmed" &&
    view.phase !== "none";
  // Settled one-sided and the payments done (never before: the entries are still being paid): nothing outside the radius is told as "among
  // the closest", guesses outside as "nobody was paid as a winner" (fix round, D19).
  const oneSided =
    view?.confirmed === true && mode === PotSettleMode.OneSided && stateKeyOf(state) === "Settled"
      ? guessAllWithin(a.pot)
        ? GUESS.oneSided
        : GUESS.nobodyPaid
      : null;
  // The value is in, but no count can run before the question is final; a count that missed waits for someone to ask for the next.
  const radiusLine: Said | null =
    view === undefined || view.phase === "none" || unpaid || (past && view.phase !== "confirmed" && !nobody)
      ? null
      : view.phase === "confirmed" && radius !== null && low !== null && measured !== null
        ? // Who shares is the snapshot's to say: before it, the closest guesses are known, nothing more (red team L2).
          (shared ? GUESS.confirmed : GUESS.known)(t(radius), t(low), t(measured + radius))
        : nobody
          ? GUESS.nobody
          : !view.final
            ? GUESS.waiting
            : view.phase === "failed"
              ? GUESS.failed(view.pass)
              : view.phase === "counting"
                ? GUESS.counting(view.entriesPassed, view.entryCount)
                : GUESS.recounting(view.pass);
  return {
    grid,
    gridLine: GUESS.grid(t(grid.min), t(grid.max), t(grid.step)),
    publicNote: GUESS.publicNote,
    paysLine: GUESS.pays(
      pot.guessCountMin > 0n ? `${moneyText(pot.guessCountMin, usdc)} ${usdc ? "USDC" : "SOL"}` : null,
    ),
    standing: GUESS.standing(pot.entryCount, `${moneyText(pot.books.pool[0] ?? 0n, usdc)} ${usdc ? "USDC" : "SOL"}`),
    mine: own
      ? { guess: own.guess, text: t(own.guess), money: `${moneyText(own.amount, usdc)} ${usdc ? "USDC" : "SOL"}` }
      : null,
    nobody,
    measured,
    radius,
    measuredLine: measured !== null ? GUESS.measured(t(measured)) : null,
    radiusLine,
    backstopLine: view?.backstopAt ? GUESS.backstop(formatUtc(view.backstopAt)) : null,
    oneSided,
    unpaid,
    shared,
    open: state.state === "Open",
    view,
  };
}

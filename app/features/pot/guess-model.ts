/**
 * Purpose: a typed guess's page as data (QUESTION-FORMATS-SPEC 1.0.6 sections 6.7, 7.2 and 14; Sprint 52): from the pot, its Cake, the chain's
 *          clock and the wallet's own entry, through the SDK's `potPublicState` (its radius view) and the grid the question names: the grid
 *          in the feed's own scale, what may be typed (`parseGuess`: a value off the grid is refused with one short line and a tip, never
 *          rounded; one guess per wallet, so a wallet that has guessed sees its guess and may only add money), the standing, the value
 *          once measured, the radius and the winners in plain words, and the 30-day backstop. Pure, so a test reads it; `null` for any pot
 *          that is not a typed guess's. No figure of what a guess would pay is made here: where the value lands decides it.
 * Version: 0.1.0
 * Sprint:  52 (lane qw)
 */
import {
  Currency,
  Format,
  formatUtc,
  onGuessGrid,
  potPublicState,
  type Cake,
  type ChainTime,
  type GuessGrid,
  type Pot,
  type PotEntry,
  type PotGuessView,
} from "@brot/sdk/read";

import type { Said } from "./copy-open";
import { GUESS } from "./guess-copy";
import { moneyText } from "./model-parts";
import { targetText } from "./question-new";

export type GuessGridView = GuessGrid & { exponent: number };

/** The question's grid and the feed's scale, or `null` for a Cake that is not a typed guess's. */
export function guessGridOf(cake: Cake): GuessGridView | null {
  if (cake.format !== Format.Guess) return null;
  return {
    min: cake.content.guessMin,
    max: cake.content.guessMax,
    step: cake.content.guessStep,
    exponent: cake.records[0]?.exponent ?? -8,
  };
}

/** A value in the feed's scale as people read it ("US$119.2"). */
export const guessText = (value: bigint, exponent: number): string => targetText(value, exponent) ?? value.toString();

/** What was typed as a point of the grid, or the line and tip that say why not (module documentation). */
export function parseGuess(text: string, g: GuessGridView): { value: bigint } | { why: Said } {
  const words = [guessText(g.min, g.exponent), guessText(g.max, g.exponent), guessText(g.step, g.exponent)] as const;
  const m = /^(\d{1,12})(?:\.(\d{1,12}))?$/.exec(text.trim());
  const places = Math.max(0, -g.exponent);
  if (!m) return { why: GUESS.format };
  const fraction = m[2] ?? "";
  // A value finer than the feed's scale cannot be a point of any grid: off the grid, not rounded.
  if (fraction.length > places) return { why: GUESS.off(...words) };
  const value = BigInt(m[1]!) * 10n ** BigInt(places) + BigInt(fraction.padEnd(places, "0") || "0");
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
  /** The measured value and the confirmed radius, in the feed's units, once there are. */
  measured: bigint | null;
  radius: bigint | null;
  measuredLine: string | null;
  /** The radius pass or the confirmed radius in words, `null` before a result. */
  radiusLine: Said | null;
  backstopLine: string | null;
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
  const radius = view?.confirmed ? view.radius : null;
  const low = measured !== null && radius !== null ? (measured > radius ? measured - radius : 0n) : null;
  const radiusLine: Said | null =
    view === undefined || view.phase === "none"
      ? null
      : view.phase === "confirmed" && radius !== null && low !== null && measured !== null
        ? GUESS.confirmed(t(radius), t(low), t(measured + radius))
        : view.phase === "counting"
          ? GUESS.counting(view.entriesPassed, view.entryCount)
          : GUESS.recounting(view.pass);
  return {
    grid,
    gridLine: GUESS.grid(t(grid.min), t(grid.max), t(grid.step)),
    publicNote: GUESS.publicNote,
    paysLine: GUESS.pays,
    standing: GUESS.standing(pot.entryCount, `${moneyText(pot.books.pool[0] ?? 0n, usdc)} ${usdc ? "USDC" : "SOL"}`),
    mine: own ? { guess: own.guess, text: t(own.guess), money: moneyText(own.amount, usdc) } : null,
    measured,
    radius,
    measuredLine: measured !== null ? GUESS.measured(t(measured)) : null,
    radiusLine,
    backstopLine: view?.backstopAt ? GUESS.backstop(formatUtc(view.backstopAt)) : null,
    open: state.state === "Open",
    view,
  };
}

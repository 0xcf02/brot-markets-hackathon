/**
 * Purpose: a typed guess's question and result as the read API's route names them, for every surface that is not the live page (the closed
 *          page, the lists' cards, My entries, the win card and its link preview; Sprint 52's fix round, coordinator M3, differential M1,
 *          red team M1): the catalogue's own sentence for the question (FORMAT_TEMPLATES.F7), the value that was measured, the confirmed
 *          radius and who won in plain words ("The closest guesses"), never a list of answers with a winner and a percentage. A void and a
 *          pot with no entry have their own lines (the state line says why a void is one); nothing is "being counted" on a closed
 *          pot. Reads the route's `names` and `view` only: no wallet, no entry. Pure.
 * Version: 0.2.0 (Sprint 53: a one-sided pot is not told as won; 0.1.0)
 * Sprint:  52 (lane qw, fix round); 53
 */
import { feedLabel, feedSymbol, FORMAT_TEMPLATES, formatUtc } from "@brot/sdk/read";
import type { PotAnswer, PotSummary } from "@brot/sdk/schemas";

import type { Said } from "./copy-open";
import { GUESS } from "./guess-copy";
import { guessText } from "./guess-model";

type Names = PotSummary["names"];

/** "Guess SOL's closing value on <date>.", from the route's names; the feed by its ticker, "an unlisted feed" when it has none. */
export function guessQuestion(names: Names | undefined): string {
  if (!names) return "A typed guess.";
  const key = names.subjects[0]?.key;
  const symbol = key ? feedSymbol(key) : null;
  const subject = symbol ? feedLabel(symbol).replace(/\/USD$/, "") : "an unlisted feed";
  return FORMAT_TEMPLATES.F7.en.replace("{subject}", subject).replace("{date}", formatUtc(BigInt(names.deadline_at)));
}

/** Whether no early guess lay outside the confirmed radius (the snapshot's `early_wrong` is zero); `false` when the route names none. */
export const nothingOutside = (p: Pick<PotAnswer, "snapshot">): boolean => {
  const wrong = p.snapshot?.early_wrong;
  return typeof wrong === "string" && /^\d+$/.test(wrong) && BigInt(wrong) === 0n;
};

export type ClosedGuess = {
  measuredLine: string | null;
  /** The confirmed radius and the range it spans, or the line that says nobody guessed. */
  radiusLine: Said | null;
  /** "The closest guesses won: n", once the radius is confirmed and the route counts them. */
  winnersLine: string | null;
  nobody: boolean;
};

/** What a closed (or listed) guess pot says of its result; every part `null` for a void, which the state line explains. */
export function closedGuess(
  p: Pick<PotAnswer, "names" | "view" | "wallets" | "snapshot" | "settle_mode">,
  voided: boolean,
): ClosedGuess {
  const none = { measuredLine: null, radiusLine: null, winnersLine: null, nobody: false };
  if (voided) return none;
  const view = p.view?.kind === "guess" ? p.view : null;
  const exponent = view?.exponent ?? p.names?.exponent ?? null;
  const nobody = view?.state === "empty" || (p.wallets === 0 && view?.state !== "confirmed");
  if (nobody) return { ...none, nobody: true, radiusLine: GUESS.nobody };
  if (!view || exponent === null || view.state !== "confirmed") return none;
  const t = (v: bigint) => guessText(v, exponent);
  // Settled one-sided or nobody right: no winner was paid, so the page says neither "share the pot" nor "won" (Sprint 53, red team M1).
  const mode = p.snapshot?.mode ?? p.settle_mode;
  const unpaid = mode === "OneSided" || mode === "NobodyRight";
  const measured = view.measured ? BigInt(view.measured) : null;
  const radius = view.confirmed_radius ? BigInt(view.confirmed_radius) : null;
  return {
    measuredLine: measured === null ? null : GUESS.measured(t(measured)),
    radiusLine:
      !unpaid && measured !== null && radius !== null
        ? GUESS.confirmed(t(radius), t(measured > radius ? measured - radius : 0n), t(measured + radius))
        : null,
    winnersLine: unpaid || view.winners === null || view.winners === undefined ? null : GUESS.closed(view.winners),
    nobody: false,
  };
}

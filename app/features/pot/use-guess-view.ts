/**
 * Purpose: a typed guess's guesses for its page's picture (Sprint 52 [PROP]), read from the read API's wallet-free pot route
 *          (`GET /api/v1/pots/:address`, its `view` of kind `guess`: the guesses as VALUES ONLY (no wallet, no amount, no time), how many
 *          there are, the winners' count and the state): public data only, so no request names the visitor's wallet, and a pot, an
 *          opening or an indexer that does not serve it leaves the picture out (never an error on the page). The earlier shape served
 *          rows with a wallet and an amount beside each guess: this reader takes the guess alone. Asked only while the page itself shows
 *          (the config read and the format on: ./gate.ts), and again when the pot's entry count moves.
 * Version: 0.2.0 (the final shape, values only; 0.1.0)
 * Sprint:  52 (lane qw)
 */
import { useEffect, useState } from "react";

import { potApi } from "@/lib/api-pots";

export type GuessState = "open" | "counting" | "confirmed" | "refunded" | "empty";
export type GuessRead = {
  guesses: bigint[];
  winners: number | null;
  guessCount: number | null;
  state: GuessState | null;
  confirmedRadius: bigint | null;
  final: boolean | null;
};

const STATES: readonly GuessState[] = ["open", "counting", "confirmed", "refunded", "empty"];
const bigOf = (v: unknown): bigint | null => (typeof v === "string" && /^-?\d+$/.test(v) ? BigInt(v) : null);

/** The guesses the route serves for `address` (the opening when named), or `null` when it serves none. */
export async function readGuesses(
  address: string,
  opening: number | undefined,
  api: { getPot: (a: string, o?: number) => Promise<{ view?: unknown }> } = potApi,
): Promise<GuessRead | null> {
  try {
    const answer = await api.getPot(address, opening);
    const view = answer.view as Record<string, unknown> | null | undefined;
    if (view?.kind !== "guess" || !Array.isArray(view.guesses)) return null;
    // The earlier shape served rows (a wallet, an amount, a time beside each guess): take the guess alone, never the rest.
    const guesses = (view.guesses as unknown[])
      .map((g) => bigOf(typeof g === "object" && g !== null ? (g as { guess?: unknown }).guess : g))
      .filter((g): g is bigint => g !== null);
    return {
      guesses,
      winners: typeof view.winners === "number" ? view.winners : null,
      guessCount: typeof view.guess_count === "number" ? view.guess_count : guesses.length,
      state: STATES.find((x) => x === view.state) ?? null,
      confirmedRadius: bigOf(view.confirmed_radius),
      final: typeof view.final === "boolean" ? view.final : null,
    };
  } catch {
    return null;
  }
}

export function useGuessView(address: string, opening: number | undefined, enabled: boolean, entryCount: number) {
  const [read, setRead] = useState<GuessRead | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void readGuesses(address, opening).then((r) => live && setRead(r));
    return () => {
      live = false;
    };
  }, [address, opening, enabled, entryCount]);
  return enabled ? read : null;
}

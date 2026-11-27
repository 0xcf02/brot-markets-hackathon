/**
 * Purpose: a typed guess's guesses for its page's picture (Sprint 52 [PROP]), read from the read API's wallet-free pot route
 *          (`GET /api/v1/pots/:address`, its `view` of kind `guess`: each entry's guess once, the winners' count): public data only, so no
 *          request names the visitor's wallet, and a pot, an opening or an indexer that does not serve it leaves the picture out
 *          (never an error on the page). Asked only while the page itself shows (the config read and the format on: ./gate.ts), and again
 *          when the pot's entry count moves.
 * Version: 0.1.0
 * Sprint:  52 (lane qw)
 */
import { useEffect, useState } from "react";

import { potApi } from "@/lib/api-pots";

export type GuessRead = { guesses: bigint[]; winners: number | null };

/** The guesses the route serves for `address` (the opening when named), or `null` when it serves none. */
export async function readGuesses(
  address: string,
  opening: number | undefined,
  api: { getPot: (a: string, o?: number) => Promise<{ view?: unknown }> } = potApi,
): Promise<GuessRead | null> {
  try {
    const answer = await api.getPot(address, opening);
    const view = answer.view as
      { kind?: string; guesses?: string[] | null; winners?: number | null } | null | undefined;
    if (view?.kind !== "guess" || !Array.isArray(view.guesses)) return null;
    return { guesses: view.guesses.map((g) => BigInt(g)), winners: view.winners ?? null };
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

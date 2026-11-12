/**
 * Purpose: a burn campaign's token in the creation box, as a pool average's is (pool-slot.ts): once the slot accepted
 *          the mint, its ticker from the live token list when the mint is listed (no ticker otherwise), for TokenLabel
 *          under the slot, and named "$TICKER (…mint)" in the sentence. The ticker is display only: the program reads
 *          the mint alone. `burnSlot` is pure; `useTokenSlots` hands the box both kinds' tokens (pool-slot.ts's and
 *          this one), reading the list the page already fetched.
 * Version: 0.1.0
 * Sprint:  43 (finding a token by its ticker), outside the plan: the founder's "todas as perguntas" (2026-11-12)
 */
import { tailOf } from "../campaigns/curve-name";
import type { LiveList } from "../token-search/live";
import { useLiveList } from "../token-search/use-live-list";
import { tokenTitle, type TokenRef } from "../tokens/token-ref";
import { accountOf, type Draft } from "./draft";
import { poolSlot } from "./pool-slot";
import type { SlotRead } from "./preview-parts";
import type { BoxWorld, DraftAccounts } from "./reads";

export type BurnSlot = { token: TokenRef | null; inputs: { tokenName?: string | null } };

export function burnSlot(draft: Draft, slot: SlotRead, list: LiveList | null): BurnSlot {
  const mint = accountOf(draft);
  if (draft.kind !== "burn" || !mint || slot.status !== "read" || slot.state.state !== "ok")
    return { token: null, inputs: {} };
  const ticker = list?.tokens.find((t) => t.mint === mint)?.ticker ?? null;
  const token: TokenRef = { mint, ticker, reviewed: null };
  return { token, inputs: { tokenName: ticker ? `${tokenTitle(token)} (${tailOf(mint)})` : null } };
}

export function useTokenSlots(draft: Draft, slot: SlotRead, accounts: DraftAccounts | null, world: BoxWorld | null) {
  const live = useLiveList();
  const average = poolSlot(draft, slot, accounts, world);
  const burn = burnSlot(draft, slot, live.status === "ready" ? live.list : null);
  return { average, burn, named: { ...average.inputs, ...burn.inputs } };
}

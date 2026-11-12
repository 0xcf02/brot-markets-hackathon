/**
 * Purpose: what the creation box hands its sections for a pool-average campaign (Sprint 43 section 6): the pool as its
 *          slot accepted it, the unit its prices are written in (read even when the pool is refused, so the target
 *          still parses and the program's own refusal shows), the distance its target keeps (the config's kind
 *          parameter slot 1, in bps), and its token: for TokenLabel, and named "$TICKER (…mint)" in the sentence, as a
 *          curve is. Pure.
 * Version: 0.1.0
 * Sprint:  43 (the pool-price kind's site)
 */
import { tailOf } from "../campaigns/curve-name";
import { tokenTitle, type TokenRef } from "../tokens/token-ref";
import type { Draft } from "./draft";
import { poolUnitOf, type PoolRead } from "./pool-check";
import type { PoolUnit } from "./pool-target";
import type { SlotRead } from "./preview-parts";
import type { BoxWorld, DraftAccounts } from "./reads";

export type PoolSlot = {
  slot: { read: PoolRead | null; unit: PoolUnit | null; distanceBps: number | null } | undefined;
  token: TokenRef | null;
  inputs: { poolUnit?: PoolUnit | null; tokenName?: string | null };
};

export function poolSlot(draft: Draft, slot: SlotRead, accounts: DraftAccounts | null, world: BoxWorld | null): PoolSlot {
  if (draft.kind !== "average") return { slot: undefined, token: null, inputs: {} };
  const read = slot.status === "read" && slot.state.state === "ok" ? (slot.state.pool ?? null) : null;
  const unit = poolUnitOf(accounts?.metric ?? null, accounts?.pool ?? null);
  const distance = world?.config?.kindParams.slots[1] ?? 0n;
  const token: TokenRef | null = read ? { mint: read.mint, ticker: read.ticker, reviewed: null } : null;
  return {
    slot: { read, unit, distanceBps: distance > 0n ? Number(distance) : null },
    token,
    inputs: { poolUnit: unit, tokenName: token ? `${tokenTitle(token)} (${tailOf(token.mint)})` : null },
  };
}

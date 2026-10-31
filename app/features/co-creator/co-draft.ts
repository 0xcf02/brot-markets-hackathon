/**
 * Purpose: path B's co-creator in the creation box (V5-PROGRAM-SPEC section 5.14; FD 2026-10-19 and 2026-10-29): a
 *          project pays the tier and names a creator who signs too, its co-creator; the co-creator's part of the creator
 *          share is 70% by default, from 0% to 100% (0 to 10,000 bps), set by the project. The co-creator signs it or
 *          leaves it; a different split is a new opening [FD 2026-10-31, Ronaldo; to review with the partners]. Pure:
 *          the address and the percentage as typed become the SDK's `CoCreatorChoice`, or the reason they cannot.
 * Version: 0.1.0 (the fix round: a percentage, not basis points, on screen)
 * Sprint:  37b (the co-creator opening, switched off)
 */
import { isAddress, type Address } from "@solana/kit";
import { CO_CREATOR_SHARE_BPS } from "@brot/sdk/read";
import type { CoCreatorChoice } from "@brot/sdk/tx";

/** The co-creator's part of the creator share by default: 70%, the creator keeping 30% [FD 2026-10-19]. */
export const DEFAULT_KOL_BPS = 7_000;
export const DEFAULT_KOL_PCT = "70";

/** A percentage as typed (at most two decimals, 0 to 100) in bps; `null` for anything else. */
export function bpsOf(text: string): number | null {
  const match = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(text.trim());
  if (!match) return null;
  const bps = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return bps >= CO_CREATOR_SHARE_BPS.min && bps <= CO_CREATOR_SHARE_BPS.max ? bps : null;
}

/** The co-creator a draft names: `undefined` for none, `null` while its address or part is not one. */
export function coCreatorOf(draft: {
  coCreator: { address: string; pct: string } | null;
}): CoCreatorChoice | null | undefined {
  if (draft.coCreator === null) return undefined;
  const at = draft.coCreator.address.trim();
  const bps = bpsOf(draft.coCreator.pct);
  return isAddress(at) && bps !== null ? { address: at as Address, shareBps: bps } : null;
}

/** The two parts of a creator share, in % with up to two decimals: the co-creator's (`bps`) and the creator's. */
export function splitText(bps: number): { kol: string; project: string } {
  const pct = (n: number) => (n / 100).toFixed(2).replace(/\.?0+$/, "");
  return { kol: pct(bps), project: pct(10_000 - bps) };
}

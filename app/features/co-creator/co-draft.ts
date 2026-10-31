/**
 * Purpose: path B's co-creator in the creation box (V5-PROGRAM-SPEC section 5.14; FD 2026-10-19 and 2026-10-29): a
 *          project pays the tier and names a KOL as co-creator, who signs too; the KOL's part of the creator share is
 *          70% by default, and either signer may change it from 0 to 10,000 bps before both sign the same bytes. Pure:
 *          the address and the split as typed become the SDK's `CoCreatorChoice`, or the reason they cannot.
 * Version: 0.0.1
 * Sprint:  37b (the co-creator opening, switched off)
 */
import { isAddress, type Address } from "@solana/kit";
import { CO_CREATOR_SHARE_BPS } from "@brot/sdk/read";
import type { CoCreatorChoice } from "@brot/sdk/tx";

/** The KOL's part of the creator share by default: 70%, the creator (the project) keeping 30% [FD 2026-10-19]. */
export const DEFAULT_KOL_BPS = 7_000;

/** A split as typed, in whole bps from 0 to 10,000; `null` for anything else. */
export function bpsOf(text: string): number | null {
  if (!/^\d{1,5}$/.test(text.trim())) return null;
  const bps = Number(text.trim());
  return bps >= CO_CREATOR_SHARE_BPS.min && bps <= CO_CREATOR_SHARE_BPS.max ? bps : null;
}

/** The co-creator a draft names: `undefined` for none, `null` while its address or split is not one. */
export function coCreatorOf(draft: { coCreator: { address: string; bps: string } | null }): CoCreatorChoice | null | undefined {
  if (draft.coCreator === null) return undefined;
  const at = draft.coCreator.address.trim();
  const bps = bpsOf(draft.coCreator.bps);
  return isAddress(at) && bps !== null ? { address: at as Address, shareBps: bps } : null;
}

/** The two parts of a creator share, in % with two decimals: the KOL's (`bps`) and the project's, the rest. */
export function splitText(bps: number): { kol: string; project: string } {
  const pct = (n: number) => (n / 100).toFixed(2).replace(/\.00$/, "");
  return { kol: pct(bps), project: pct(10_000 - bps) };
}

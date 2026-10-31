/**
 * Purpose: the escrows' rent in the fee vault (V5-PROGRAM-SPEC 1.0.10 §5.13; Sprint 29b's open item 1, Sprint 37 lane
 *          s37a), pure: a payout into a new escrow takes the escrow's rent (2,039,280 lamports at today's rent) from the
 *          fee vault's SOL above its own minimum (`EscrowRentUnavailable` when it is short), and the SOL sweep never
 *          takes the fee vault below `ESCROW_RENT_FLOOR` (ten such rents). Escrows spend that floor until they are
 *          released, so `escrow_rent_low` fires when the SOL above the minimum is below the floor. The keeper alerts;
 *          it never tops the fee vault up (the orchestrator's brief for Sprint 37, against the spec's "the keeper tops
 *          the fee vault up": the session log's open question). Only once the config has a USDC mint: before that no
 *          escrow can be opened, and a new deployment's fee vault holds no more than its minimum.
 * Version: 0.1.0
 * Sprint:  37 (lane s37a)
 */
import { ESCROW_RENT_FLOOR, type GlobalConfig } from "@brot/sdk/read";

import type { Finding } from "./watch-rules";

/** The fee vault's own minimum: a data-less account's rent at today's rent ((128 + 0) bytes × 3,480 × 2 years). */
export const FEE_VAULT_RENT = 890_880n;
const NONE = "11111111111111111111111111111111";

/** `escrow_rent_low` when the fee vault's SOL above its minimum is below the escrows' floor; null otherwise. */
export function escrowRentLow(feeVault: { lamports: bigint } | null, config: GlobalConfig | null): Finding | null {
  if (!config || config.usdcMint === NONE || !feeVault) return null;
  const spare = feeVault.lamports - FEE_VAULT_RENT;
  if (spare >= ESCROW_RENT_FLOOR) return null;
  return {
    kind: "escrow_rent_low",
    key: "fee_vault",
    detail: { spareLamports: Number(spare), floorLamports: Number(ESCROW_RENT_FLOOR) },
  };
}

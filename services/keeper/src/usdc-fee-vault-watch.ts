/**
 * Purpose: the escrows' rent in the fee vault (V5-PROGRAM-SPEC 1.0.10 §5.13; Sprint 29b's open item 1, Sprint 37 lane
 *          s37a), pure: a payout into a new escrow takes the escrow's rent (a token account's) from the fee vault's SOL
 *          above its own minimum (`EscrowRentUnavailable` when it is short), and the SOL sweep never takes the fee
 *          vault below `ESCROW_RENT_FLOOR` (ten such rents). Escrows spend that floor until they are released, so the
 *          first escrow already takes the vault under the floor: the alert fires only when the floor is really at
 *          risk, the SOL above the minimum below `ESCROW_ALERT_RENTS` escrow rents [PROP], both minimums read from the
 *          RPC (the chain view's `rents`), never a constant. The keeper alerts; it never tops the fee vault up
 *          [FD 2026-10-31, Ronaldo; to review with the partners]. Only once the config has a USDC mint: before that
 *          no escrow can be opened.
 * Version: 0.2.0 (Sprint 37's fix round: the rents from the RPC, the threshold in escrow rents)
 * Sprint:  37 (lane s37a)
 */
import { ESCROW_RENT_FLOOR, type GlobalConfig } from "@brot/sdk/read";

import type { Finding } from "./watch-rules";

/** Escrow rents left above the fee vault's minimum under which `escrow_rent_low` fires [PROP]. */
export const ESCROW_ALERT_RENTS = 3n;
const NONE = "11111111111111111111111111111111";

/** `escrow_rent_low` when fewer than `ESCROW_ALERT_RENTS` escrow rents are left above the fee vault's minimum. */
export function escrowRentLow(
  feeVault: { lamports: bigint } | null,
  config: GlobalConfig | null,
  rents: { feeVault: bigint; token: bigint } | undefined,
): Finding | null {
  if (!config || config.usdcMint === NONE || !feeVault || !rents) return null;
  const spare = feeVault.lamports - rents.feeVault;
  const threshold = ESCROW_ALERT_RENTS * rents.token;
  if (spare >= threshold) return null;
  return {
    kind: "escrow_rent_low",
    key: "fee_vault",
    detail: {
      ...{ spareLamports: Number(spare), thresholdLamports: Number(threshold) },
      ...{ escrowRentLamports: Number(rents.token), floorLamports: Number(ESCROW_RENT_FLOOR) },
    },
  };
}

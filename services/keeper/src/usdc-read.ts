/**
 * Purpose: what the keeper reads before a USDC act (Sprint 37, lane s37a), each in one batched account read: the mint a
 *          campaign's or a voucher's token vault holds (`["vault_token", holder]`, the mint it opened or was loaded
 *          with), and each recipient's ATA as the program's `token/payee.rs` reads it (usdc-token.ts); and the escrows
 *          a landed payout moved units into, remembered for their release (usdc-escrows.ts).
 * Version: 0.1.0 (Sprint 37's fix round: moved out of settle-usdc.ts)
 * Sprint:  37 (lane s37a)
 */
import type { Address } from "@solana/kit";
import { escrowAddress, vaultTokenAddress } from "@brot/sdk/read";
import { ataAddress } from "@brot/sdk/tx";

import { fetchMany } from "./chain";
import type { ItemResult } from "./landing";
import type { SettleContext } from "./settle";
import type { Step } from "./settle-plan";
import { payoutsOf } from "./usdc-build";
import type { UsdcState } from "./usdc-state";
import { mintOf, payeeOf, type Payee } from "./usdc-token";

/** The mint a campaign's or a voucher's token vault holds, or null when it has none (not a USDC holder). */
export async function holderMint(ctx: SettleContext, holder: Address): Promise<Address | null> {
  const at = await vaultTokenAddress(holder);
  const { accounts } = await fetchMany(ctx.landing.rpc, [at]);
  return mintOf(accounts.get(at) ?? null);
}

/** Each wallet's payee, read at its ATA of `mint`. */
export async function payeesOf(ctx: Pick<SettleContext, "landing">, wallets: readonly Address[], mint: Address) {
  const atas = await Promise.all(wallets.map((wallet) => ataAddress(wallet, mint)));
  const { accounts } = await fetchMany(ctx.landing.rpc, atas);
  return new Map<string, Payee>(wallets.map((w, i) => [w, payeeOf(accounts.get(atas[i]!) ?? null, w, mint)]));
}

/** An item sent with escrow slots: the step and the wallets whose payout moves into their escrow. */
export type Moved = { step: Step; escrow: ReadonlySet<string> };

/** Remembers the escrows that landed items moved units into, for their release. */
export async function rememberEscrows(
  state: UsdcState,
  mint: Address,
  results: readonly ItemResult[],
  moved: Map<string, Moved>,
) {
  for (const result of results) {
    const sent = moved.get(result.key);
    if (result.outcome !== "landed" || !sent) continue;
    for (const { wallet, source } of payoutsOf(sent.step)) {
      if (!sent.escrow.has(wallet)) continue;
      state.escrows.set(await escrowAddress(source, wallet, mint), { source, recipient: wallet, mint });
    }
  }
}

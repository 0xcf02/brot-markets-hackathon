/**
 * Purpose: the wallet a person connected comes back on its own after a full page load (F5, a new tab, the admin
 *          panel's load after signing in), until they disconnect it. wallet-adapter remembers the wallet's name in
 *          localStorage (`walletName`) and, with `autoConnect`, asks that wallet to connect silently: Wallet Standard
 *          wallets (Phantom, Solflare, the Mobile Wallet Adapter) connect without a window only when they already
 *          trust the site, and fail quietly otherwise, which forgets the name. The policy answers yes only for that
 *          restore: once the person picks a wallet in "Connect a wallet", the picker connects it itself (so its error
 *          still shows there), and the anonymous campaign wallet never reconnects, since it is opened on /private.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (Ronaldo, 2026-11-03: "since I connect the first time, keep me logged, users too")
 */
import type { Adapter } from "@solana/wallet-adapter-base";

export type ReconnectPolicy = {
  /** WalletProvider's `autoConnect`: whether to restore the remembered wallet. Stable for the page's life. */
  shouldReconnect: (adapter: Pick<Adapter, "name">) => Promise<boolean>;
  /** The picker calls it before `select()`: from then on, connecting is the picker's. */
  notePick: () => void;
};

export function reconnectPolicy(never: readonly string[]): ReconnectPolicy {
  let picked = false;
  return {
    shouldReconnect: async (adapter) => !picked && !never.includes(adapter.name),
    notePick: () => {
      picked = true;
    },
  };
}

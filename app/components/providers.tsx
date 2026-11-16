"use client";

import { useEffect, useMemo, type ReactNode } from "react";
import { ConnectionContext, WalletProvider } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import { PhantomWalletAdapter } from "@solana/wallet-adapter-phantom";
import type { AccountName } from "@brot/sdk/schemas";
import "@solana/wallet-adapter-react-ui/styles.css";

import { ToastProvider } from "@/components/toast";
import { CLUSTER, RPC_URL } from "@/lib/config";
import { CurveNamesProvider } from "@/features/campaigns/curve-names";
import { CampaignWalletAdapter } from "@/features/private-mode/campaign-wallet-adapter";
import { WinWatch } from "@/features/victory/win-watch";
import { ClusterConnection } from "@/features/wallet/cluster-connection";
import { registerMwaOnce } from "@/features/wallet/register-mwa";
import { SolBalanceProvider } from "@/features/wallet/sol-balance-provider";
import { SolflareExtensionOnly } from "@/features/wallet/solflare-extension-only";
import { WalletPickerProvider, siteReconnect } from "@/features/wallet/wallet-picker";
import { mwaOnly, solflareNetworkOf } from "@/features/wallet/web-shell";

/** `curveNames`: the reviewed names of graduation curves, read by the root layout on the server. */
export function Providers({ children, curveNames }: { children: ReactNode; curveNames: readonly AccountName[] }) {
  // Phantom and Solflare are listed (greyed when missing; in a browser on Android, a link that opens the page inside
  // the wallet's app), Solflare on the site's network and, but on an iPhone, only through its extension
  // (solflare-extension-only.ts: never its blocked iframe); any other Wallet Standard wallet (Backpack, MWA on Android,
  // ...) is discovered automatically. Inside the Android app only MWA connects (web-shell.ts). The anonymous mode's
  // campaign wallet is listed everywhere once /private opens it (features/private-mode).
  const wallets = useMemo(
    () =>
      typeof navigator !== "undefined" && mwaOnly(navigator.userAgent)
        ? [new CampaignWalletAdapter()]
        : [
            new PhantomWalletAdapter(),
            new SolflareExtensionOnly({ network: solflareNetworkOf(CLUSTER) }),
            new CampaignWalletAdapter(),
          ],
    [],
  );
  // The MWA wallet registers once, for the site's cluster. A cluster without an MWA chain is logged, not thrown.
  useEffect(() => {
    try {
      registerMwaOnce({ cluster: CLUSTER, origin: window.location.origin });
    } catch (error) {
      console.warn("MWA not registered:", error instanceof Error ? error.message : "unknown error");
    }
  }, []);
  // wallet-adapter-react's ConnectionProvider with one change: the connection names the site's cluster to the wallet
  // adapter, which reads the chain of a send from the RPC URL, and v5's relay URL names none (cluster-connection.ts).
  const connection = useMemo(
    () => ({ connection: new ClusterConnection(RPC_URL, CLUSTER, { commitment: "confirmed" }) }),
    [],
  );
  return (
    <ConnectionContext.Provider value={connection}>
      {/* A first connection only from the user's "Connect" gesture; after a page load (F5, a new tab, the admin
          sign-in's load) the wallet connected before reconnects silently, until it is disconnected (reconnect.ts). */}
      <WalletProvider wallets={wallets} autoConnect={siteReconnect.shouldReconnect}>
        <WalletModalProvider>
          <WalletPickerProvider>
            {/* One balance for the whole site, refreshed after a landing, on a timer and on return to the tab. */}
            <SolBalanceProvider>
              <CurveNamesProvider names={curveNames}>
                <ToastProvider>
                  {/* The connected wallet's wins since it was last here, on any page (features/victory). */}
                  <WinWatch />
                  {children}
                </ToastProvider>
              </CurveNamesProvider>
            </SolBalanceProvider>
          </WalletPickerProvider>
        </WalletModalProvider>
      </WalletProvider>
    </ConnectionContext.Provider>
  );
}

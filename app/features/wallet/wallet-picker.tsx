/**
 * Purpose: "Connect" opens this list (the approved prototype's "Connect a wallet" dialog, ui/wallet.js): every wallet
 *          the browser has, detected ones first and the missing ones greyed, and the one a person picks is selected
 *          and connected (S1: a first connection only from that click). After a page load the wallet connected before
 *          comes back on its own (reconnect.ts, `siteReconnect`); once a person picks here, connecting is this list's.
 *          What the wallet answers when it does not connect shows here, never swallowed: a refusal, a locked wallet or
 *          the wrong network used to look like nothing. On Android the Mobile Wallet Adapter is one of the rows, and in
 *          a browser there, as on a tablet in desktop mode, a missing Phantom or Solflare is a link that opens the page
 *          inside its app (open-in-wallet.ts), under "No wallet detected" when the browser has none. One list for the whole site, opened by every Connect. The rows wait for hydration: on
 *          the server every adapter is "Unsupported", so a list built there differed from the browser's first render
 *          (React #418) and made the whole page render again. The list steps aside while a wallet connects, so the
 *          wallet's own prompt is never behind it (picker-shown.ts), and comes back with the reason if it fails; a
 *          connection closes it until the next "Connect", so Disconnect no longer brings it back by itself.
 * Version: 0.4.2 (closed by a connection, bug #10; 0.4.1, tablets in desktop mode too, and "No wallet detected"; 0.4.0, Phantom and Solflare open their apps
 *          from an Android browser; 0.3.0, steps aside while connecting;
 *          0.2.0, the remembered wallet reconnects after a page load; 0.1.1, the rows after hydration)
 * Sprint:  09 (site shell, theme and wallet), in the UI overhaul; the 2026-10-13 hydration fix; 2026-11-03 reconnect
 */
"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { WalletReadyState } from "@solana/wallet-adapter-base";
import { useWallet } from "@solana/wallet-adapter-react";
import { AlertTriangle, ShieldCheck } from "lucide-react";

import { Dialog } from "@/components/ui/dialog";
import { CampaignWalletName } from "@/features/private-mode/campaign-wallet-adapter";
import { useIsClient } from "@/lib/use-is-client";
import { PICKER } from "./copy";
import { openInWalletLink } from "./open-in-wallet";
import { pickerOpenAfter, pickerShown } from "./picker-shown";
import { reconnectPolicy } from "./reconnect";
import { opensWalletApps } from "./web-shell";

/** The site's one reconnect policy (providers.tsx passes it to WalletProvider): never the anonymous wallet. */
export const siteReconnect = reconnectPolicy([CampaignWalletName]);

const Picker = createContext<{ open: () => void }>({ open: () => undefined });

/** Opens the "Connect a wallet" list. */
export const useWalletPicker = () => useContext(Picker);

const RANK: Record<WalletReadyState, number> = {
  [WalletReadyState.Installed]: 0,
  [WalletReadyState.Loadable]: 1,
  [WalletReadyState.NotDetected]: 2,
  [WalletReadyState.Unsupported]: 3,
};

const usable = (state: WalletReadyState) => state === WalletReadyState.Installed || state === WalletReadyState.Loadable;

const reasonOf = (error: unknown) => (error instanceof Error && error.message ? error.message : PICKER.unknown);

export function WalletPickerProvider({ children }: { children: ReactNode }) {
  const { wallets, wallet, select, connect, connected, connecting } = useWallet();
  const [open, setOpen] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  // The wallet a person picked: `select()` is asynchronous, so the connection starts once it is the selected one.
  const wanted = useRef<string | null>(null);

  const start = (name: string) => connect().catch((error: unknown) => setFailure(PICKER.failed(name, reasonOf(error))));

  useEffect(() => {
    const name = wanted.current;
    if (!name || !wallet || wallet.adapter.name !== name || connected || connecting) return;
    wanted.current = null;
    void start(name);
    // `start` closes over `connect`, which is in the list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wallet, connected, connecting, connect]);

  const pick = (name: string) => {
    setFailure(null);
    // From here the picker connects, so a refusal shows in this list instead of the library's silent retry.
    siteReconnect.notePick();
    // A wallet already selected (remembered from an earlier visit) does not change on select(): connect it now.
    if (wallet?.adapter.name === name) return void start(name);
    wanted.current = name;
    select(name as Parameters<typeof select>[0]);
  };

  // A connection closes the list until the next "Connect": kept open, Disconnect brought it back by itself (bug #10).
  if (open !== pickerOpenAfter({ open, connected })) setOpen(false);

  const client = useIsClient();
  const rows = client
    ? [...wallets]
        .filter((w) => w.readyState !== WalletReadyState.Unsupported)
        // The anonymous wallet is a row only while /private has a session open; there is nothing to install.
        .filter((w) => w.adapter.name !== CampaignWalletName || w.readyState === WalletReadyState.Loadable)
        .sort((a, b) => RANK[a.readyState] - RANK[b.readyState])
    : [];
  const appLinks = client && opensWalletApps(navigator.userAgent, navigator.maxTouchPoints);
  // Nothing in the browser itself (a tablet in desktop mode): the list says so above the links to the wallets' apps.
  const noneHere = appLinks && !rows.some((w) => usable(w.readyState));
  return (
    <Picker.Provider value={{ open: () => (setFailure(null), setOpen(true)) }}>
      {children}
      <Dialog open={pickerShown({ open, connected, connecting })} title={PICKER.title} onClose={() => setOpen(false)}>
        <div className="stack">
          {noneHere ? <p className="t-caption">{PICKER.noneHere}</p> : null}
          {rows.map((w) => {
            const busy = connecting && wallet?.adapter.name === w.adapter.name;
            const label = (
              <span className="inline-flex items-center gap-2.5">
                {/* eslint-disable-next-line @next/next/no-img-element -- the wallet's own data-URI icon */}
                <img src={w.adapter.icon} alt="" width={22} height={22} className="rounded" />
                {w.adapter.name}
              </span>
            );
            // On Android, and on a tablet in desktop mode, a missing Phantom or Solflare opens this page inside its app.
            const appLink =
              appLinks && w.readyState === WalletReadyState.NotDetected
                ? openInWalletLink(w.adapter.name, window.location)
                : null;
            if (appLink) {
              return (
                <a key={w.adapter.name} href={appLink} className="btn wide between">
                  {label}
                  <span className="t-caption">{PICKER.openApp}</span>
                </a>
              );
            }
            return (
              <button
                key={w.adapter.name}
                type="button"
                className="btn wide between"
                disabled={!usable(w.readyState) || connecting}
                onClick={() => pick(w.adapter.name)}
              >
                {label}
                <span className="t-caption">
                  {busy
                    ? PICKER.connecting
                    : w.readyState === WalletReadyState.Installed
                      ? PICKER.detected
                      : w.readyState === WalletReadyState.Loadable
                        ? PICKER.ready
                        : PICKER.missing}
                </span>
              </button>
            );
          })}
          {failure ? (
            <p role="alert" className="notice danger">
              <AlertTriangle className="size-4" aria-hidden="true" />
              <span>{failure}</span>
            </p>
          ) : null}
          <div className="notice">
            <ShieldCheck className="size-[18px]" aria-hidden="true" />
            <p>{PICKER.safe}</p>
          </div>
          <p className="t-caption">{PICKER.devnet}</p>
        </div>
      </Dialog>
    </Picker.Provider>
  );
}

/**
 * Purpose: the site-wide win notification (Ronaldo, 2026-11-14: when a baker comes back to the site, on any page, a
 *          notice of what was won while away). With a wallet connected, once when it connects and again every ten
 *          minutes while the tab is in view, the wallet's newest unseen wins (find-wins.ts) raise the toast that stays
 *          until closed, bottom right (full width on a phone), with "See your win": the Victory Screen opens on the
 *          page when that win's box is shown there, else the closed campaign's page opens with it (`?win=1`). It
 *          shares the campaign page's flag (seen.ts), so each win is announced once per campaign and wallet. Its reads
 *          wait out the relay's rate limit (patient-rpc.ts), and a look cut short is tried again within minutes: in the
 *          founder's test of 2026-11-16 the relay refused reads while the page loaded, and no notification came.
 *          Since Sprint 51 a pot's win is announced the same way (./pot-wins.ts), only while a pot format is on and only for a
 *          pot that is no house demonstration.
 * Version: 0.3.0 (Sprint 51: a pot's win; 0.2.0, patient reads and a soon retry; 0.1.0, the first notification)
 * Sprint:  outside the roadmap (the Victory Screen, Brioche card #100); 51
 */
"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useWallet } from "@solana/wallet-adapter-react";

import { useToast } from "@/components/toast";
import { asset } from "@/lib/base-path";
import { RPC_URL } from "@/lib/config";
import { patientRpc } from "@/features/my-entries/patient-rpc";
import { ART } from "./card-draw";
import { closedQuestionOf } from "./closed-question";
import { WIN } from "./copy";
import { potItemShown, potSurfaceOpen } from "@/features/pot/gate";
import { loadConfig } from "@/features/pot/load";
import type { GlobalConfig } from "@brot/sdk/read";
import { closedLookup, findWins, type FoundWin } from "./find-wins";
import { findPotWins, paidPots, potLookup, potToastOf, type PotWin } from "./pot-wins";
import { multipleOf, netOf } from "./model";
import { amountOf, closedWinCampaignOf } from "./present";
import { markSeen, seeHere, shouldRaise } from "./seen";

const EVERY_MS = 10 * 60_000;
/** A look cut short (a refused read, a campaign not in the read API yet) is tried again this soon, this many times. */
const SOON_MS = 30_000;
const SOON_TRIES = 4;

export function WinWatch() {
  const { publicKey } = useWallet();
  const wallet = publicKey?.toBase58() ?? null;
  const toast = useToast();
  const router = useRouter();
  useEffect(() => {
    if (!wallet) return;
    let live = true;
    const raise = ({ campaign, win, item }: FoundWin) => {
      if (!shouldRaise(campaign, wallet)) return;
      // Sprint 47 (red team M1): no site-wide toast for a house demonstration's win.
      if (closedWinCampaignOf(item).demo) return;
      const money = closedWinCampaignOf(item).money;
      const page = `/c/${item.id}?opening=${item.opening}&win=1`;
      toast({
        kind: "success",
        sticky: true,
        image: asset(ART[money]),
        title: WIN.toastTitle(`+${amountOf(netOf(win), money)}`),
        description: WIN.toastText(multipleOf(win), closedQuestionOf(item)),
        action: { label: WIN.see, onClick: () => seeHere(campaign) || router.push(page) },
        onDismiss: () => markSeen(campaign, wallet),
      });
    };
    // Its reads wait out the relay's rate limit, as My entries' do, and stop when the wallet changes or leaves.
    const stop = new AbortController();
    const reader = patientRpc(RPC_URL, stop.signal);
    let tries = 0;
    let soon: number | undefined;
    const again = () => {
      if (!live || tries >= SOON_TRIES) return;
      tries += 1;
      soon = window.setTimeout(() => void look(), SOON_MS);
    };
    // Sprint 51: a pot's win, announced in the same words. Nothing of a pot is read while no pot format is on: the config
    // is read once per connection, and only then, and a pot the page would not show the wallet is never announced.
    let config: GlobalConfig | null | undefined;
    const raisePot = (win: PotWin) => {
      if (!shouldRaise(win.pot, wallet)) return;
      const said = potToastOf(win);
      toast({
        kind: "success",
        sticky: true,
        image: asset(ART[win.usdc ? "USDC" : "SOL"]),
        title: said.title,
        description: said.description,
        action: { label: WIN.see, onClick: () => router.push(said.page) },
        onDismiss: () => markSeen(win.pot, wallet),
      });
    };
    const potLook = async (): Promise<boolean> => {
      config ??= await loadConfig(reader).catch(() => null);
      if (!potSurfaceOpen(config)) return true;
      const read = await paidPots(reader, wallet);
      const got = await findPotWins(read, wallet, potLookup, (p) => potItemShown(config, p.names, wallet));
      if (live) got.wins.forEach(raisePot);
      return got.complete;
    };
    const look = (): Promise<void> =>
      findWins(reader, wallet, closedLookup())
        .then(async ({ wins, complete }) => {
          if (!live) return;
          wins.forEach(raise);
          const whole = (await potLook().catch(() => false)) && complete;
          if (whole) tries = 0;
          else again();
        })
        .catch(() => again());
    void look();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void look();
    }, EVERY_MS);
    return () => {
      live = false;
      stop.abort();
      window.clearInterval(timer);
      window.clearTimeout(soon);
    };
  }, [wallet, toast, router]);
  return null;
}

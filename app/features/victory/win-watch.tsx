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
 * Version: 0.3.1 (Sprint 54: the campaigns lookup stops with the look; 0.3.0, Sprint 51: a pot's win; 0.2.0, patient reads and a soon retry; 0.1.0, the first notification)
 * Sprint:  outside the roadmap (the Victory Screen, Brioche card #100); 51; 54
 */
"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useWallet } from "@solana/wallet-adapter-react";

import { useDismissToast, useToast } from "@/components/toast";
import { asset } from "@/lib/base-path";
import { ART } from "./card-draw";
import { closedQuestionOf } from "./closed-question";
import { WIN } from "./copy";
import { loadConfig } from "@/features/pot/load";
import { potApi } from "@/lib/api-pots";
import { stopped } from "@/features/my-entries/patient-rpc";
import type { GlobalConfig } from "@brot/sdk/read";
import { closedLookup, findWins, type FoundWin } from "./find-wins";
import { potWinLook } from "./pot-look";
import { potSeenId, potToastOf, type PotWin } from "./pot-wins";
import type { SignaturesOnce } from "./signatures";
import { holdLook, listedFor, readerFor } from "./wallet-look";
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
  const dismissToast = useDismissToast();
  const router = useRouter();
  useEffect(() => {
    if (!wallet) return;
    let live = true;
    // The toasts this wallet's effect raised: they leave the screen when the wallet is switched or disconnected (privacy L2).
    const raisedToasts: number[] = [];
    const raise = ({ campaign, win, item }: FoundWin) => {
      if (!shouldRaise(campaign, wallet)) return;
      // Sprint 47 (red team M1): no site-wide toast for a house demonstration's win.
      if (closedWinCampaignOf(item).demo) return;
      const money = closedWinCampaignOf(item).money;
      const page = `/c/${item.id}?opening=${item.opening}&win=1`;
      raisedToasts.push(
        toast({
          kind: "success",
          sticky: true,
          image: asset(ART[money]),
          title: WIN.toastTitle(`+${amountOf(netOf(win), money)}`),
          description: WIN.toastText(multipleOf(win), closedQuestionOf(item)),
          action: { label: WIN.see, onClick: () => seeHere(campaign) || router.push(page) },
          onDismiss: () => markSeen(campaign, wallet),
        }),
      );
    };
    // Its reads wait out the relay's rate limit, as My entries' do, share the wallet's one reader and listing with the pot page's box (./wallet-look.ts), and stop when another wallet connects.
    const letGo = holdLook(wallet);
    const reader = readerFor(wallet);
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
    // A pot's win is flagged by its address AND opening (an address can be asked again).
    const raisePot = (win: PotWin) => {
      const id = potSeenId(win.pot, win.opening);
      if (!shouldRaise(id, wallet)) return;
      const said = potToastOf(win);
      raisedToasts.push(
        toast({
          kind: "success",
          sticky: true,
          image: asset(ART[win.usdc ? "USDC" : "SOL"]),
          title: said.title,
          description: said.description,
          action: { label: WIN.see, onClick: () => router.push(said.page) },
          onDismiss: () => markSeen(id, wallet),
        }),
      );
    };
    const potLook = async (listed: SignaturesOnce): Promise<boolean> => {
      config ??= await loadConfig(reader).catch(() => null);
      const got = await potWinLook({ rpc: reader, wallet, config, api: potApi, listed });
      if (live) got.wins.forEach(raisePot);
      return got.complete;
    };
    const look = (): Promise<void> => {
      // The wallet's newest signatures are listed once for both looks.
      const listed = listedFor(wallet);
      return findWins(
        reader,
        wallet,
        closedLookup(() => stopped(reader)),
        listed,
      )
        .then(async ({ wins, complete }) => {
          if (!live) return;
          wins.forEach(raise);
          const whole = (await potLook(listed).catch(() => false)) && complete;
          if (whole) tries = 0;
          else again();
        })
        .catch(() => again());
    };
    void look();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void look();
    }, EVERY_MS);
    return () => {
      live = false;
      raisedToasts.forEach((id) => dismissToast(id));
      window.clearInterval(timer);
      window.clearTimeout(soon);
      // The last surface to let go stops this wallet's reads under way and forgets its reader (Sprint 53, red team L8).
      letGo();
    };
  }, [wallet, toast, dismissToast, router]);
  return null;
}

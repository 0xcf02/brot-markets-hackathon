/**
 * Purpose: the site-wide win notification (Ronaldo, 2026-11-14: when a baker comes back to the site, on any page, a
 *          notice of what was won while away). With a wallet connected, once when it connects and again every ten
 *          minutes while the tab is in view, the wallet's newest unseen wins (find-wins.ts) raise the toast that stays
 *          until closed, bottom right (full width on a phone), with "See your win": the Victory Screen opens on the
 *          page when that win's box is shown there, else the closed campaign's page opens with it (`?win=1`). It
 *          shares the campaign page's flag (seen.ts), so each win is announced once per campaign and wallet.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (the Victory Screen, Brioche card #100)
 */
"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useWallet } from "@solana/wallet-adapter-react";
import type { ClosedCampaign } from "@brot/sdk/schemas";

import { useToast } from "@/components/toast";
import { asset } from "@/lib/base-path";
import { rpc } from "@/lib/rpc";
import { questionOf } from "@/features/campaigns/sentence";
import { ART } from "./card-draw";
import { WIN } from "./copy";
import { closedLookup, findWins, type FoundWin } from "./find-wins";
import { multipleOf, netOf } from "./model";
import { amountOf, closedWinCampaignOf } from "./present";
import { markSeen, seeHere, shouldRaise } from "./seen";

const EVERY_MS = 10 * 60_000;

/** The closed campaign's question, as its page words it (a graduation curve by its address: no name read here). */
export const questionFor = (item: ClosedCampaign): string =>
  questionOf({
    ...{ kind: item.kind, direction: item.direction, feedIdHex: item.feed_id, target: item.target },
    ...{ priceExponent: item.price_exponent, metricAccount: item.metric_account, accountName: null },
    deadlineAt: BigInt(item.deadline_at),
    poolUnit: null,
  });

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
      const money = closedWinCampaignOf(item).money;
      const page = `/c/${item.id}?opening=${item.opening}&win=1`;
      toast({
        kind: "success",
        sticky: true,
        image: asset(ART[money]),
        title: WIN.toastTitle(`+${amountOf(netOf(win), money)}`),
        description: WIN.toastText(multipleOf(win), questionFor(item)),
        action: { label: WIN.see, onClick: () => seeHere(campaign) || router.push(page) },
        onDismiss: () => markSeen(campaign, wallet),
      });
    };
    const look = () =>
      findWins(rpc, wallet, closedLookup()).then(
        (wins) => live && wins.forEach(raise),
        () => undefined,
      );
    void look();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void look();
    }, EVERY_MS);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, [wallet, toast, router]);
  return null;
}

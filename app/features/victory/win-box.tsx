/**
 * Purpose: the ways into the Victory Screen on a campaign's page, live or closed, for the connected wallet's paid win
 *          only (more came back than went in): the box in "Your entry" with "See your win", the win notification (a
 *          toast that stays until closed, once per campaign and wallet in this browser, shared with the site-wide
 *          one, win-watch.tsx) and `?win=1` in the address (that notification's and My entries' link), which opens it
 *          at once. Opening it or closing the notification marks the win as seen.
 * Version: 0.2.0 (the closed page too: the campaign as `WinCampaign`, the price read here; 0.1.0, the first screen)
 * Sprint:  outside the roadmap (the Victory Screen, Brioche card #100)
 */
"use client";

import { useEffect, useMemo, useState } from "react";

import { useToast } from "@/components/toast";
import { Button } from "@/components/ui/button";
import { asset, BASE_PATH } from "@/lib/base-path";
import { CLUSTER } from "@/lib/config";
import { ART } from "./card-draw";
import { WIN } from "./copy";
import type { Win } from "./model";
import { winView, type WinCampaign, type WinView } from "./present";
import { markSeen, SEE_WIN, shouldRaise } from "./seen";
import { useSolUsdNow } from "./use-sol-usd-now";
import { VictoryDialog } from "./victory-dialog";

/** `address`: the campaign account's address (the seen flag's key); `data`: the campaign as the screen needs it. */
type Props = {
  address: string;
  data: WinCampaign;
  wallet: string;
  win: Win;
  question: string;
  /** Sprint 52: a pot's own page path (`/p/<pot>?opening=2`), where the campaign's `/c/<id>` does not fit. */
  page?: string;
  /** Sprint 52: what changes in a pot's view after the campaign's rules built it (its words for the winning answers). */
  refine?: (view: WinView) => WinView;
};

const siteHost = () => (typeof window === "undefined" ? "brot.markets" : `${window.location.host}${BASE_PATH}`);

export function WinBox({ address, data, wallet, win, question, page, refine }: Props) {
  const [open, setOpen] = useState(false);
  const toast = useToast();
  const money = data.money;
  const price = useSolUsdNow(open && money === "SOL");
  const link = `${siteHost()}${page ?? `/c/${data.id}`}`;
  const view = useMemo(() => {
    const built = winView(data, win, question, price, link, CLUSTER !== "mainnet-beta");
    return refine ? refine(built) : built;
  }, [data, win, question, price, link, refine]);
  const campaign = address;
  const art = asset(ART[money]);
  const { net, multiple } = view;

  useEffect(() => {
    const see = () => {
      markSeen(campaign, wallet);
      setOpen(true);
    };
    const url = new URL(window.location.href);
    if (url.searchParams.get("win") === "1") {
      // The site-wide notification's link, or My entries': the screen opens at once (from a promise, so no state is
      // set in the effect itself), and the address drops the flag so a later render does not open it again.
      url.searchParams.delete("win");
      window.history.replaceState(window.history.state, "", url);
      void Promise.resolve().then(see);
      return;
    }
    if (!shouldRaise(campaign, wallet)) return;
    toast({
      kind: "success",
      sticky: true,
      image: art,
      title: WIN.toastTitle(net),
      description: WIN.toastText(multiple, question),
      action: { label: WIN.see, onClick: see },
      onDismiss: () => markSeen(campaign, wallet),
    });
  }, [campaign, wallet, toast, art, net, multiple, question]);

  // The site-wide notification clicked on this page: the screen opens here (seen.ts, `seeHere`).
  useEffect(() => {
    const onSee = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== campaign) return;
      event.preventDefault();
      markSeen(campaign, wallet);
      setOpen(true);
    };
    window.addEventListener(SEE_WIN, onSee);
    return () => window.removeEventListener(SEE_WIN, onSee);
  }, [campaign, wallet]);

  return (
    <>
      <div className="vs-box">
        {/* eslint-disable-next-line @next/next/no-img-element -- the site's own picture, already sized */}
        <img src={art} alt="" width={64} height={64} />
        <p>
          <b>{view.net}</b> · {view.multiple} {WIN.whatYouPutIn}
        </p>
        <Button
          small
          onClick={() => {
            markSeen(campaign, wallet);
            setOpen(true);
          }}
        >
          {WIN.see}
        </Button>
      </div>
      <VictoryDialog open={open} onClose={() => setOpen(false)} view={view} url={`https://${link}`} />
    </>
  );
}

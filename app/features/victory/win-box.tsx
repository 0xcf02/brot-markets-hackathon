/**
 * Purpose: the ways into the Victory Screen on a campaign's page, for the connected wallet's paid win only (more came
 *          back than went in): the box in "Your entry" with "See your win", the win notification (a toast that stays
 *          until closed, once per campaign and wallet in this browser) and `?win=1` in the address (My entries' link),
 *          which opens it at once. Opening it or closing the notification marks the win as seen.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (the Victory Screen, Brioche card #100)
 */
"use client";

import { useEffect, useMemo, useState } from "react";

import { useToast } from "@/components/toast";
import { Button } from "@/components/ui/button";
import { asset, BASE_PATH } from "@/lib/base-path";
import { CLUSTER } from "@/lib/config";
import type { PageData } from "@/features/campaign-page/load";
import { useSolUsd } from "@/features/campaign-page/use-sol-usd";
import { moneyOf } from "@/features/usdc/money";
import { ART } from "./card-draw";
import { WIN } from "./copy";
import type { Win } from "./model";
import { winView } from "./present";
import { markSeen, shouldRaise } from "./seen";
import { VictoryDialog } from "./victory-dialog";

type Props = { data: PageData; wallet: string; win: Win; question: string };

const siteHost = () => (typeof window === "undefined" ? "brot.markets" : `${window.location.host}${BASE_PATH}`);

export function WinBox({ data, wallet, win, question }: Props) {
  const [open, setOpen] = useState(false);
  const toast = useToast();
  const money = moneyOf(data.campaign.currency);
  const price = useSolUsd(data.chain, data.config, open && money === "SOL");
  const link = `${siteHost()}/c/${data.campaign.id}`;
  const view = useMemo(
    () => winView(data.campaign, win, question, price, link, CLUSTER !== "mainnet-beta"),
    [data.campaign, win, question, price, link],
  );
  const campaign = data.address;
  const art = asset(ART[money]);
  const { net, multiple } = view;

  useEffect(() => {
    const see = () => {
      markSeen(campaign, wallet);
      setOpen(true);
    };
    const url = new URL(window.location.href);
    if (url.searchParams.get("win") === "1") {
      // My entries' link: the screen opens at once (from a promise, so no state is set in the effect itself), and the
      // address drops the flag so a later render does not open it again.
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

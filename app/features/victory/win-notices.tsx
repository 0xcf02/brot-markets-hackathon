/**
 * Purpose: on My entries, the win notification for each paid win this browser has not shown yet (two at most a
 *          visit), staying until closed; its action opens the campaign's page with the Victory Screen open
 *          (`/c/<id>?win=1`). Closing it marks the win as seen, as opening the screen does.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (the Victory Screen, Brioche card #100)
 */
"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

import { useToast } from "@/components/toast";
import { asset } from "@/lib/base-path";
import type { Row } from "@/features/my-entries/model";
import { ART } from "./card-draw";
import { WIN } from "./copy";
import { multipleOf, netOf, winOfRow } from "./model";
import { amountOf } from "./present";
import { markSeen, shouldRaise } from "./seen";

const AT_MOST = 2;

export function WinNotices({ rows, wallet }: { rows: readonly Row[]; wallet: string | null }) {
  const toast = useToast();
  const router = useRouter();
  useEffect(() => {
    if (!wallet) return;
    let raised = 0;
    for (const row of rows) {
      if (raised >= AT_MOST) break;
      const win = winOfRow(row.sides, row.received);
      const id = row.id;
      if (!win || !id || !shouldRaise(row.campaign, wallet)) continue;
      raised += 1;
      const money = row.money ?? "SOL";
      toast({
        kind: "success",
        sticky: true,
        image: asset(ART[money]),
        title: WIN.toastTitle(`+${amountOf(netOf(win), money)}`),
        description: WIN.toastText(multipleOf(win), row.title),
        action: { label: WIN.see, onClick: () => router.push(`/c/${id}?win=1`) },
        onDismiss: () => markSeen(row.campaign, wallet),
      });
    }
  }, [rows, wallet, toast, router]);
  return null;
}

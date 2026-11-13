/**
 * Purpose: what /c/[id] renders (2026-11-12): the live campaign page, or, when the link names a closed campaign
 *          (`?opening=`, as a closed card on the home page links it), that campaign's history. An id can be used again
 *          after its first campaign closes, so a link to the earlier one must say which; with no opening the id means
 *          the campaign on-chain now, and the page falls back to the newest closed one only when there is none
 *          (missing-page.tsx). A link whose opening is not a closed campaign of this id shows the live page, as before.
 * Version: 0.1.0
 * Sprint:  11 (site: campaign page and entry); 12; the closed campaigns' history
 */
"use client";

import { useWallet } from "@solana/wallet-adapter-react";

import { Skeleton } from "@/components/ui/skeleton";
import type { Prefill } from "@/features/entry/entry-panel";
import type { Unlisted } from "@/features/report/unlisted";
import { CampaignPage } from "./campaign-page";
import { ClosedCampaignPage } from "./closed-page";
import { campaignIdFrom } from "./load";
import { useClosedCampaign } from "./use-closed";
import type { VoidNote } from "./void-note";

export function CampaignRoute(props: {
  idParam: string;
  /** The `?opening=` of the link, a closed campaign's own; `null` for a plain id. */
  opening: number | null;
  prefill: Prefill;
  notes: VoidNote[];
  unlisted: Unlisted | null;
}) {
  const { publicKey } = useWallet();
  const history = useClosedCampaign(
    campaignIdFrom(props.idParam),
    props.opening,
    props.opening !== null,
    props.unlisted?.opensAt ?? null,
  );
  if (props.opening !== null && history.status === "loading") {
    return (
      <div className="grid gap-3" aria-busy="true">
        <Skeleton className="h-28" />
        <Skeleton className="h-64" />
      </div>
    );
  }
  if (history.status === "found") {
    return (
      <ClosedCampaignPage
        item={history.item}
        all={history.all}
        idParam={props.idParam}
        wallet={publicKey?.toBase58() ?? null}
        unlisted={props.unlisted}
      />
    );
  }
  return <CampaignPage idParam={props.idParam} prefill={props.prefill} notes={props.notes} unlisted={props.unlisted} />;
}

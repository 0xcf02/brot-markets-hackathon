/**
 * Purpose: the campaign page's added prizes (V5-PROGRAM-SPEC 1.0.5 §5.5; Sprint 34): the "sponsored by" badge (each
 *          prize still open, by wallet, with its US$ and its pot part; the creator's own named as such), the seeded-pot
 *          notice when a seeder joined [AC], "Add a prize to this pot" within the limits (sponsor.ts), prepared by the
 *          SDK's `prepareSponsorPrize` (A-8, the checks in the program's order, the quote, the summary of the bytes, the
 *          simulation) and signed by the wallet through the act sheet, and the share card, drawn in the browser.
 * Version: 0.1.0
 * Sprint:  34 (the site for v5)
 */
"use client";

import { useState } from "react";
import { address, createNoopSigner } from "@solana/kit";
import type { PrizeSponsor } from "@brot/sdk/read";

import { shortAddress, tx } from "@/lib/brot";
import { BUILT_FOR } from "@/lib/deploy";
import { rpc } from "@/lib/rpc";
import { ActSheet } from "@/features/act/act-sheet";
import { actOf, refusalWords } from "@/features/act/site-act";
import { chance } from "@/features/entry/estimate";
import { sol4 } from "@/features/entry/amount";
import { Button } from "@/components/ui/button";
import { SEEDED, SPONSOR } from "./copy-v5";
import type { PageData } from "./load";
import { cardPng, shareCardSvg } from "./share-card";
import { prizeWindowOf, usdOf } from "./sponsor";

export function SponsorPanel(props: {
  data: PageData;
  sponsors: readonly PrizeSponsor[] | null;
  wallet: string | null;
  question: string;
  onSent: () => void;
}) {
  const { data, sponsors } = props;
  const c = data.campaign;
  const [text, setText] = useState("");
  const wallets = new Set((sponsors ?? []).map((s) => String(s.sponsor)));
  const room = prizeWindowOf({ campaign: c, config: data.config, wallet: props.wallet, now: data.chain.unixTimestamp, sponsors: wallets });
  const usd = room.open ? usdOf(text, room) : null;
  const seeded = c.seederYes + c.seederNo > 0n;
  const third = (sponsors ?? []).filter((s) => s.sponsor !== c.creator);

  async function share() {
    const odds = chance(c.poolYes, c.poolNo);
    const svg = shareCardSvg({
      question: props.question,
      potSol: sol4(c.poolYes + c.poolNo + c.prizeLamports + c.sponsorPrizeLamports),
      yesPct: odds?.yes ?? null,
      sponsors: third.map((s) => ({ who: shortAddress(s.sponsor), usd: s.usd })),
      url: pageUrl(),
    });
    const png = await cardPng(svg);
    const link = document.createElement("a");
    link.href = URL.createObjectURL(png ?? new Blob([svg], { type: "image/svg+xml" }));
    link.download = `brot-campaign-${c.id}.${png ? "png" : "svg"}`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1_000);
  }

  return (
    <section aria-labelledby="sponsor-title" className="panel space-y-3" data-testid="sponsor-panel">
      <h2 id="sponsor-title" className="panel-head">
        {SPONSOR.title}
      </h2>
      {sponsors === null ? null : sponsors.length === 0 ? (
        <p className="m-0 text-sm text-muted">{SPONSOR.none}</p>
      ) : (
        <div data-testid="sponsored-by">
          <p className="m-0 text-xs font-medium text-muted">{SPONSOR.by}</p>
          <ul className="m-0 list-none space-y-1 p-0 text-sm">
            {sponsors.map((s) => (
              <li key={String(s.sponsor)} className="tabular-nums">
                {SPONSOR.item(s.sponsor === c.creator ? SPONSOR.creatorOwn : shortAddress(s.sponsor), s.usd, s.prizeLamports)}
              </li>
            ))}
          </ul>
        </div>
      )}
      {seeded ? (
        <p className="notice m-0 text-xs" data-notice="seeded">
          <b>{SEEDED.title}.</b> {SEEDED.text(c.seederYes, c.seederNo)}
        </p>
      ) : null}
      {room.open ? (
        <div className="space-y-2">
          <p className="m-0 text-xs">{room.creator ? SPONSOR.creatorLead : SPONSOR.addLead(room.min, room.max, room.left)}</p>
          <p className="m-0 text-xs text-muted">{SPONSOR.split(c.sponsorPrizeBps)}</p>
          <label className="block text-xs font-medium text-muted">
            {SPONSOR.amount}
            <input
              inputMode="numeric"
              value={text}
              onChange={(e) => setText(e.target.value)}
              className="mt-1 min-h-11 w-full rounded-sm border border-field-line bg-bg px-3 text-base text-text tabular-nums"
            />
          </label>
          {text && usd === null ? <p className="m-0 text-xs text-error">{SPONSOR.amountBad(room.min, room.max)}</p> : null}
          <ActSheet
            label={SPONSOR.prepare}
            disabled={usd === null}
            onSent={props.onSent}
            prepare={async (wallet) => {
              if (usd === null) return SPONSOR.amountBad(room.min, room.max);
              const p = await tx.prepareSponsorPrize({
                rpc,
                sponsor: createNoopSigner(address(wallet)),
                campaign: data.address,
                usd,
                deploySlot: BUILT_FOR,
              });
              if (p.stage === "check") return refusalWords(p.check.refusal.errorName);
              const most = p.ok ? p.debit.maxTotal : p.summary.lamportsAtMost + p.summary.networkFeeAtMost;
              const bytes = p.ok ? p.transaction.messageBytes : new Uint8Array();
              return actOf({ summary: p.summary, simulation: p.simulation, messageBytes: new Uint8Array(bytes), most });
            }}
          />
        </div>
      ) : room.why === "full" ? (
        <p className="m-0 text-xs text-muted">{SPONSOR.full}</p>
      ) : null}
      {sponsors && sponsors.length > 0 ? (
        <div className="space-y-1">
          <p className="m-0 text-xs text-muted">{SPONSOR.cardLead}</p>
          <Button small variant="secondary" onClick={share}>
            {SPONSOR.download}
          </Button>
        </div>
      ) : null}
    </section>
  );
}

/** The page's own address, for the card's footer. */
const pageUrl = () => (typeof location === "undefined" ? "brot.markets" : location.href.split("?")[0]);

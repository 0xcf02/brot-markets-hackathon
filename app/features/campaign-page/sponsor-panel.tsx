/**
 * Purpose: the campaign page's added prizes (V5-PROGRAM-SPEC 1.0.5 §5.5; Sprint 34): the "sponsored by" badge (each
 *          prize still open, by wallet, with its US$ and its pot part; the creator's own named as such), the seeded-pot
 *          notice when a seeder joined [AC], "Add a prize to this pot" within the limits (sponsor.ts), prepared by the
 *          SDK's `prepareSponsorPrize` (A-8, the checks in the program's order, the quote, the summary of the bytes, the
 *          simulation) and signed by the wallet through the act sheet, after the notice that an added prize is public and
 *          permanent [AC]; the sheet starts over when the amount changes; and the share card, drawn in the browser.
 *          A list of prizes that could not be read says so, with "Try again" (Sprint 36 lane s36f2, use-list.ts).
 *          Since 2026-11-11 on a USDC campaign too: the prize in USDC from the sponsor's own USDC account, a wallet that
 *          cannot pay told why before anything is built, the share card in the pot's currency.
 * Version: 0.4.0 (USDC; 0.3.0, Sprint 36 lane s36f2: the list's failure shown; 0.2.0, the review round: the notice)
 * Sprint:  34 (the site for v5); 36; USDC on devnet
 */
"use client";

import { USDC_PRIZE } from "@/features/usdc/copy-usdc";
import { figure, moneyOf, usdcText } from "@/features/usdc/money";
import { useState } from "react";
import { address, createNoopSigner } from "@solana/kit";
import type { PrizeSponsor } from "@brot/sdk/read";

import { shortAddress, tx } from "@/lib/brot";
import { BUILT_FOR } from "@/lib/deploy";
import { rpc } from "@/lib/rpc";
import { ActSheet } from "@/features/act/act-sheet";
import { actKey } from "@/features/act/sign-check";
import { refusalWords, sponsorAct } from "@/features/act/site-act";
import { chance } from "@/features/entry/estimate";
import { Button } from "@/components/ui/button";
import { useAnswerNames } from "@/features/cake/answer-names";
import { LISTS, SEEDED, SPONSOR } from "./copy-v5";
import { ListFailed } from "./list-failed";
import type { PageData } from "./load";
import { cardPng, shareCardSvg } from "./share-card";
import { prizeWindowOf, usdOf } from "./sponsor";
import { readyList, type ListRead } from "./use-list";
import { useSolUsd } from "./use-sol-usd";

export function SponsorPanel(props: {
  data: PageData;
  read: ListRead<PrizeSponsor>;
  wallet: string | null;
  question: string;
  onSent: () => void;
}) {
  const { data, read } = props;
  const sponsors = readyList(read.state);
  const c = data.campaign;
  const [text, setText] = useState("");
  const names = useAnswerNames();
  const wallets = new Set((sponsors ?? []).map((s) => String(s.sponsor)));
  const price = useSolUsd(data.chain, data.config, props.wallet === c.creator);
  const room = prizeWindowOf({
    campaign: c,
    config: data.config,
    wallet: props.wallet,
    now: data.chain.unixTimestamp,
    sponsors: wallets,
    price,
  });
  const usd = room.open ? usdOf(text, room) : null;
  const seeded = c.seederYes + c.seederNo > 0n;
  const third = (sponsors ?? []).filter((s) => s.sponsor !== c.creator);
  const money = moneyOf(c.currency);

  async function share() {
    const odds = chance(c.poolYes, c.poolNo);
    const svg = shareCardSvg({
      question: props.question,
      potSol: figure(c.poolYes + c.poolNo + c.prizeLamports + c.sponsorPrizeLamports, money),
      unit: money,
      yesPct: odds?.yes ?? null,
      answers: names,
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
      {read.state?.status === "failed" ? (
        <ListFailed text={LISTS.sponsorsFailed} onRetry={read.retry} testId="sponsors-failed" />
      ) : sponsors === null ? null : sponsors.length === 0 ? (
        <p className="m-0 text-sm text-muted">{SPONSOR.none}</p>
      ) : (
        <div data-testid="sponsored-by">
          <p className="m-0 text-xs font-medium text-muted">{SPONSOR.by}</p>
          <ul className="m-0 list-none space-y-1 p-0 text-sm">
            {sponsors.map((s) => (
              <li key={String(s.sponsor)} className="tabular-nums">
                {SPONSOR.item(s.sponsor === c.creator ? SPONSOR.creatorOwn : shortAddress(s.sponsor), s.usd, s.prizeLamports, moneyOf(c.currency))}
              </li>
            ))}
          </ul>
        </div>
      )}
      {seeded ? (
        <p className="notice m-0 text-xs" data-notice="seeded">
          <b>{SEEDED.title}.</b> {SEEDED.text(c.seederYes, c.seederNo, money)}
        </p>
      ) : null}
      {/* Since 2026-11-11 a USDC campaign takes an added prize too (the founders' go), paid in USDC units. */}
      {room.open ? (
        <div className="space-y-2">
          <p className="m-0 text-xs">
            {room.creator
              ? money === "USDC"
                ? USDC_PRIZE.creatorLead(room.min)
                : SPONSOR.creatorLead(room.min, room.minLamports ?? c.minEntryLamports, price !== null)
              : SPONSOR.addLead(room.min, room.max, room.left)}
          </p>
          <p className="m-0 text-xs text-muted">{SPONSOR.split(c.sponsorPrizeBps)}</p>
          {money === "USDC" ? <p className="m-0 text-xs text-muted">{USDC_PRIZE.note}</p> : null}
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
          <p className="notice m-0 text-xs" data-notice="sponsor-public">
            {SPONSOR.publicNotice}
          </p>
          <ActSheet
            key={actKey(data.address, usd)}
            label={SPONSOR.prepare}
            onMaybeSent={props.onSent}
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
              if (p.stage === "funds")
                return USDC_PRIZE.funds(p.funds.problem, usdcText(p.funds.need), usdcText(p.funds.have));
              return sponsorAct(p, BUILT_FOR);
            }}
          />
        </div>
      ) : !room.open && room.why === "full" ? (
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

/**
 * Purpose: the campaign page's header (spec 3.5 of Sprint -1): the way back, the kind, the public state from chain time
 *          (A-7), the team chip, the sentence as the page's one <h1>, asked ("…$150?"), the rule in one line with the
 *          deadline as a live countdown (rule-line.tsx; the moment in UTC and local time on its hover) and the whole
 *          rule, with the moment, folded under "Full rules", who opened it (a link to the opening transaction on
 *          Solscan, once found), and the creator
 *          notice on burn, lock and stake campaigns (BR-26) with the creator's own entry when the creator's wallet has
 *          one. A graduation curve is named by its ticker, never by its address alone; since Sprint 43 by its token's
 *          label, once read: icon, ticker and mint, copyable, with its explorer link (TokenLabel). A check-in campaign
 *          names its event and day, and says unfolded that the count is Brot's copy. A USDC campaign's header says so
 *          ("Pot in USDC"), since a house campaign's line names no amount (2026-11-11). Since 2026-11-17 the top line
 *          ends with Share (features/campaign-share), unless the team unlisted the campaign (`listed`). Since Sprint 44
 *          a campaign whose source a third party or its operator moves cheaply says who can (./copy-questions.ts).
 * Version: 0.4.2 (Sprint 46: kind 9's rule by what it counts, no creator notice on the Clock; 0.4.1, Sprint 45: the closed-day flag, drawn once confirmed; 0.4.0, Sprint 44: the manipulable sentence by rule; 0.3.9, 2026-11-17: Share; 0.3.8, Sprint 43: the token's label; 0.3.7, 2026-11-11: the USDC tag; 0.3.6, 2026-11-10: an event theme's
 *          accent on the question's last words; 0.3.5, 2026-11-09: the check-in kind's event, day and copy notice;
 *          0.3.4, Sprint 23's scaffold review: the team chip by the creator against the config's team; 0.3.3, the
 *          deadline as a countdown; 0.3.2, the curve's name; 0.3.1, Ronaldo, 2026-10-11: the rule in one line, the
 *          rest folded, the opening linked on Solscan; 0.2.0, the approved prototype's `.cp-head`)
 * Sprint:  11 (site: campaign page and entry); 23; 43; 44; 45; 47 (kind 19's lines, features/cake; the creator notice
 *          in ./creator-note.tsx, its sides by the page's answer names)
 */
"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowLeft, ArrowUpRight, ChevronDown, Info } from "lucide-react";

import { StateChip } from "@/components/ui/state-chip";
import { openedByTeam, teamOf } from "@brot/sdk/read";
import { shortAddress } from "@/lib/brot";
import { solscanTx } from "@/lib/config";
import { rpc } from "@/lib/rpc";
import { CURRENCY } from "@/features/usdc/copy-usdc";
import { exactOf, moneyOf } from "@/features/usdc/money";
import { CakeNotes } from "@/features/cake/cake-notes";
import { CAKE_COPY } from "@/features/cake/copy";
import { cakeFlags, cakeOf, cakeTermsOf } from "@/features/cake/view";
import { KINDS } from "@/features/campaigns/card-parts";
import { TokenLabel } from "@/features/tokens/token-label";
import type { TokenRef } from "@/features/tokens/token-ref";
import { checkinDayText, checkinEventOf } from "@/features/campaigns/checkin-day";
import { clockCounts } from "@/features/campaigns/sentence-questions";
import { CampaignShare } from "@/features/campaign-share/campaign-share";
import { ClosedDayNote } from "@/features/feed-hours/closed-day-note";
import { KIND_NAME, PAGE, ruleText } from "./copy";
import { CHECKIN_COPY } from "./copy-checkins";
import { CreatorNote } from "./creator-note";
import { ManipulableNote } from "./manipulable-note";
import { accentParts, eventThemeOf } from "./event-theme";
import { local, priceAsset, stateChip, utc, valueText } from "./format";
import type { PageData } from "./load";
import { openingSignature } from "./opening";
import type { Proof } from "./proof";
import { RuleLine } from "./rule-line";

/** The question, with an event theme's last words set in the event's colour when it ends with them. */
export function titleOf(sentence: string, id: bigint) {
  const theme = eventThemeOf(id);
  const parts = theme ? accentParts(sentence, theme.accent) : null;
  if (!parts) return sentence;
  return (
    <>
      {parts[0]}
      <span className="ev-accent">{parts[1]}</span>
    </>
  );
}

/**
 * `accountName`: a graduation curve's name (its ticker with the mint's last characters), in place of the address;
 * `token`: its token once read, shown as its label (icon, ticker, mint) in the name's place; `listed`: false when the
 * team unlisted this campaign, which then shows no Share.
 */
export function CampaignHeader({
  data,
  proof,
  sentence,
  accountName = null,
  token = null,
  listed = true,
}: {
  data: PageData;
  proof: Proof;
  sentence: string;
  accountName?: string | null;
  token?: TokenRef | null;
  listed?: boolean;
}) {
  const c = data.campaign;
  const cake = cakeOf(c, data.metric);
  const checkins = proof.kind === "checkins";
  const event = checkins ? checkinEventOf(c.metricAccount) : null;
  const name = proof.price?.symbol ?? accountName ?? event ?? shortAddress(c.metricAccount);
  const terms = {
    kind: proof.kind,
    name,
    target: valueText(proof.kind, c.target, c.priceExponent, priceAsset(proof.kind, c.feedId, data.poolAsset ?? null)),
    below: proof.comparator === "≤" && (proof.kind === "price" || proof.kind === "close" || proof.kind === "average"),
    deadline: `${utc(c.deadlineAt)} (${local(c.deadlineAt)})`,
    epoch: c.epoch.toString(),
    day: checkins ? (checkinDayText(c.deadlineAt) ?? undefined) : undefined,
    counts: proof.kind === "clock" ? (clockCounts(c.metricAccount) ?? undefined) : undefined,
    ...cakeTermsOf(c, cake),
  };
  // The line links the transaction that opened the campaign, once its history names it (opening.ts).
  const [opening, setOpening] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    openingSignature(rpc, data.address, c.opensAt).then(
      (signature) => live && setOpening(signature),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [data.address, c.opensAt]);
  // A house opening, or a creator on the config's team, a paid opening included (Sprint 23's scaffold review).
  const byTeam = openedByTeam(c, teamOf(data.config));
  const money = moneyOf(c.currency);
  const opened = `${
    byTeam ? PAGE.openedByTeam : PAGE.openedBy(shortAddress(c.creator), exactOf(c.prizeLamports, money), money)
  } · ${utc(c.opensAt)}`;
  return (
    <header className="cp-head">
      <Link href="/" className="cp-back">
        <ArrowLeft className="size-3.5" aria-hidden="true" />
        {PAGE.back}
      </Link>
      <div className="cp-eyebrow">
        <span className={`chip cp-kind kind-${proof.kind}`}>
          <span aria-hidden="true">{KINDS[proof.kind].tile}</span>
          {proof.kind === "cake" ? CAKE_COPY.kindOf(cake?.format) : KIND_NAME[proof.kind]}
        </span>
        {token ? <TokenLabel token={token} className="cp-name" /> : <span className="cp-name">{name}</span>}
        <span className="cp-state">
          <StateChip state={stateChip(data.view, c.settleMode)} />
          {byTeam ? <span className="chip">{PAGE.team}</span> : null}
          {money === "USDC" ? (
            <span className="chip" data-testid="currency-tag">
              {CURRENCY.tag}
            </span>
          ) : null}
        </span>
        {listed ? <CampaignShare id={c.id.toString()} question={sentence} /> : null}
      </div>
      <h1 className="cp-title">{titleOf(sentence, c.id)}</h1>
      <RuleLine terms={terms} deadlineAt={c.deadlineAt} chainNow={data.chain.unixTimestamp} />
      <details className="fold cp-fullrule">
        <summary>
          {PAGE.fullRules}
          <ChevronDown className="size-3.5" aria-hidden="true" />
        </summary>
        <p className="cp-rule">{ruleText(terms)}</p>
      </details>
      <p className="cp-by">
        {opening ? (
          <a href={solscanTx(opening)} target="_blank" rel="noreferrer" className="cp-opened" title={PAGE.onSolscan}>
            {opened}
            <ArrowUpRight className="size-3" aria-hidden="true" />
          </a>
        ) : (
          opened
        )}
      </p>
      <CreatorNote kind={proof.kind} entry={data.creatorEntry} money={money} demo={cakeFlags(cake).demo} />
      {/* Sprint 44: who can move the number this campaign reads, by its source (QUESTION-FORMATS-SPEC 3.2, 14). */}
      <ManipulableNote kind={c.kind} />
      {/* Sprint 47: kind 19's period, elapsed time, Cake, demonstration and manipulable lines (features/cake). */}
      <CakeNotes cake={cake} cakeAddress={c.metricAccount} 
        open={data.view.state === "Open"}
        chainNow={data.chain.unixTimestamp}
        chainEpoch={data.chain.epoch}
      />
      {/* Sprint 45 (P-1c): a gold or stock deadline when its price is not updated; drawn once its words are confirmed. */}
      <ClosedDayNote campaign={c} />
      {checkins ? (
        <div role="note" className="cp-creator mt-3">
          <Info className="size-4" aria-hidden="true" />
          <p>
            <b>{CHECKIN_COPY.title}</b> {CHECKIN_COPY.text}
          </p>
        </div>
      ) : null}
      {checkins ? (
        <p className="cp-by mt-3 flex items-center gap-2">
          <span>This campaign is a partnership with</span>
          <a href="https://www.geckovision.tech/" target="_blank" rel="noreferrer" aria-label="Gecko">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/img/gecko/gecko-logo.svg" alt="Gecko" className="h-6 w-auto" />
          </a>
        </p>
      ) : null}
    </header>
  );
}

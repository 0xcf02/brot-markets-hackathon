/**
 * Purpose: "Check before you sign" for a USDC entry (Sprint 37b; A-3): what leaves the USDC account (the entry and its
 *          Turbo, in USDC) and what leaves the wallet in SOL (the rents, back at settlement, and the network fee), each
 *          from the SDK's preparation of the very bytes the wallet signs; the approved notices (review-notes.tsx); and
 *          the summary of those bytes. The button names the units. Shown only for a USDC campaign, which the site offers
 *          only while the USDC switch is on.
 * Version: 0.0.1
 * Sprint:  37b (the site in USDC, switched off)
 */
"use client";

import { useSideName } from "@/features/cake/answer-names";
import { Button } from "@/components/ui/button";
import { exactSol } from "@/features/campaign-page/copy-states";
import { SHEET } from "@/features/entry/copy";
import type { ReviewFacts } from "@/features/entry/entry-review";
import { ReviewNotes } from "@/features/entry/review-notes";
import type { EntryChoice, ReadyJoin } from "@/features/entry/submit";
import { USDC_REVIEW } from "./copy-usdc";
import { usdc2, usdcText } from "./money";

const Line = ({ label, value }: { label: string; value: string }) => (
  <p className="er-line">
    <span>{label}</span>
    <span className="tabular-nums">{value}</span>
  </p>
);

export function UsdcReview({
  ready,
  choice,
  facts,
  busy = false,
  onBack,
  onSign,
}: {
  ready: ReadyJoin;
  choice: EntryChoice;
  facts: ReviewFacts;
  busy?: boolean;
  onBack: () => void;
  onSign: () => void;
}) {
  const sideName = useSideName();
  const units = ready.debit.usdc;
  if (!units) return null;
  const sol = ready.debit.rents + ready.debit.networkFee;
  return (
    <div className="er" data-currency="usdc">
      <div className="er-top">
        <div className="min-w-0">
          <h3>{facts.sentence}</h3>
          <p className="er-id">{SHEET.campaign(facts.campaignId)}</p>
        </div>
        <div className="er-side">
          <small>{SHEET.yourSide}</small>
          <b data-side={choice.side}>{sideName(choice.side)}</b>
        </div>
      </div>
      <div className="er-box-body" data-testid="usdc-cost">
        <Line label={USDC_REVIEW.youPay} value={`${usdcText(units.amount)} USDC`} />
        {units.turbo > 0n ? <Line label={USDC_REVIEW.turbo} value={`${usdcText(units.turbo)} USDC`} /> : null}
        <Line label={USDC_REVIEW.rents} value={`${exactSol(ready.debit.rents)} SOL`} />
        <Line label={USDC_REVIEW.fee} value={`${exactSol(ready.debit.networkFee)} SOL`} />
        <p className="er-note">
          <b>{USDC_REVIEW.total(usdcText(units.units), exactSol(sol))}</b>
        </p>
      </div>
      <ReviewNotes facts={facts} />
      <details className="er-box">
        <summary>{USDC_REVIEW.bytes}</summary>
        <pre>{ready.summary.lines.join("\n")}</pre>
      </details>
      <div className="er-foot">
        <div className="er-foot-btns">
          <Button variant="secondary" wide onClick={onBack} disabled={busy}>
            {SHEET.back}
          </Button>
          <Button wide onClick={onSign} disabled={busy} aria-busy={busy}>
            {busy ? SHEET.readying : USDC_REVIEW.sign(usdc2(units.units, "up"))}
          </Button>
        </div>
        <p>{USDC_REVIEW.walletShows}</p>
      </div>
    </div>
  );
}

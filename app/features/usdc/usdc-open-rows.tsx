/**
 * Purpose: a USDC opening's charge in "Check before you sign" (Sprint 37b; V5-PROGRAM-SPEC section 5.13): the tier's
 *          price in USDC with no price read, its prize and its opening fee, and the bound the bytes carry (its exact
 *          units: nothing moves it, so no margin), all from the SDK's preparation; the rents and the network fee stay
 *          the review's own SOL rows.
 * Version: 0.0.1
 * Sprint:  37b (the site in USDC, switched off)
 */
import type { ReactNode } from "react";

import type { ReadyOpening } from "@/features/open-campaign/submit";
import { USDC_OPEN } from "./copy-usdc";
import { usdcText } from "./money";

export const ReviewRow = ({ label, children, note }: { label: string; children: ReactNode; note?: string }) => (
  <div className="grid grid-cols-[minmax(0,10rem)_1fr] gap-x-3 gap-y-0.5 border-b border-line py-2 text-sm last:border-0 max-sm:grid-cols-1">
    <dt className="text-muted">{label}</dt>
    <dd className="break-words tabular-nums">
      {children}
      {note ? <small className="block text-xs text-muted">{note}</small> : null}
    </dd>
  </div>
);

export function UsdcRows({ ready, tier }: { ready: ReadyOpening; tier: string | undefined }) {
  const usdc = ready.debit.usdc;
  if (!usdc) return null;
  const pay = ready.check.payment;
  const pct = (part: bigint) => (pay.paid > 0n ? `${(Number((part * 10_000n) / pay.paid) / 100).toFixed(0)}%` : "0%");
  return (
    <>
      <ReviewRow label={`The ${tier ?? ""} tier`} note={USDC_OPEN.chargeNote(usdcText(usdc.units))}>
        <b>{USDC_OPEN.charge(usdcText(usdc.units))}</b>
      </ReviewRow>
      <ReviewRow label={USDC_OPEN.prize(pct(pay.prize))}>{USDC_OPEN.charge(usdcText(pay.prize))}</ReviewRow>
      <ReviewRow label={USDC_OPEN.fee(pct(pay.fee))}>{USDC_OPEN.charge(usdcText(pay.fee))}</ReviewRow>
      <ReviewRow label="At most">{USDC_OPEN.charge(usdcText(usdc.maxUnits))}</ReviewRow>
    </>
  );
}

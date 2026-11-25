/**
 * Purpose: the join panel under a pot's answers (QUESTION-FORMATS-SPEC 1.0.5 sections 7.1 and 14; A-3; Sprint 50): the amount
 *          for the answer chosen, then "Review", which prepares the join (./use-pot-join.ts) and shows the review drawn from
 *          what was prepared: the lines the wallet will show, read from the very bytes it signs, and "Sign in wallet" for
 *          exactly that message. The weight's sentences sit above the amount. A refusal says the SDK's own plain words; any
 *          other failure the page's own short line, never the preparation's text (the privacy review, L1).
 * Version: 0.1.0
 * Sprint:  50 (lane qw)
 */
"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { POT_COPY } from "./copy";
import { usePotJoin } from "./use-pot-join";

const TEN = 10n;

/** An amount typed in SOL or USDC, in lamports or units; `null` for anything that is not a positive amount. */
export function unitsOf(text: string, usdc: boolean): bigint | null {
  const match = /^(\d{1,12})(?:\.(\d{1,9}))?$/.exec(text.trim());
  if (!match) return null;
  const places = usdc ? 6 : 9;
  const fraction = (match[2] ?? "").slice(0, places).padEnd(places, "0");
  const units = BigInt(match[1]!) * TEN ** BigInt(places) + BigInt(fraction === "" ? "0" : fraction);
  return units > 0n ? units : null;
}

export function PotJoinPanel(props: {
  pot: string;
  answer: number;
  name: string;
  usdc: boolean;
  weightLines: string[];
  reload: () => void;
  onClose: () => void;
}) {
  const { flow, wallet, review, sign, reset } = usePotJoin(props.pot, props.reload);
  const [text, setText] = useState("");
  const amount = unitsOf(text, props.usdc);
  const J = POT_COPY.join_;
  return (
    <section className="panel grid gap-2" aria-label={POT_COPY.join(props.name)}>
      <h2 className="panel-head">{POT_COPY.join(props.name)}</h2>
      {props.weightLines.map((line) => (
        <p key={line} className="text-sm text-muted">
          {line}
        </p>
      ))}
      {flow.step === "review" ? (
        <div className="grid gap-2" data-testid="pot-review">
          <p className="text-sm">{J.lead}</p>
          <ul className="grid gap-1 text-sm">
            {flow.ready.summary.lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <div className="flex gap-2">
            <Button onClick={sign}>{J.sign}</Button>
            <Button variant="secondary" onClick={reset}>
              {J.back}
            </Button>
          </div>
        </div>
      ) : flow.step === "landed" ? (
        <Notice tone="info">{J.landed}</Notice>
      ) : (
        <div className="grid gap-2">
          <label className="grid gap-1 text-xs font-medium text-muted">
            {J.amount(props.usdc)}
            <input
              inputMode="decimal"
              value={text}
              onChange={(e) => setText(e.target.value)}
              className="min-h-9 rounded-sm border border-line bg-transparent px-2 text-sm text-text"
            />
          </label>
          {!wallet ? <p className="text-sm text-muted">{J.connect}</p> : null}
          {flow.step === "refused" ? <Notice tone="warn">{flow.why}</Notice> : null}
          {flow.step === "failed" ? (
            <Notice tone="warn">
              {POT_COPY.failed} {POT_COPY.failedTip}
            </Notice>
          ) : null}
          {flow.step === "preparing" || flow.step === "sending" ? (
            <p className="text-sm text-muted">{flow.step === "sending" ? J.signing : J.preparing}</p>
          ) : null}
          <div className="flex gap-2">
            <Button
              disabled={!wallet || amount === null || flow.step === "preparing" || flow.step === "sending"}
              onClick={() => amount !== null && review(props.answer, amount, false)}
            >
              {amount === null ? J.noAmount : J.review}
            </Button>
            <Button variant="secondary" onClick={props.onClose}>
              {J.back}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}

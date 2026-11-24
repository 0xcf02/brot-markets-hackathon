/**
 * Purpose: kind 19's opening after "Review and sign" (A-3, T17): the review (the question, its two answers, the most
 *          the opening takes, SOL and USDC apart, with the rents that come back), the signing steps and a failure as the
 *          main box shows them (../open-campaign/sheet-steps.tsx), a preparation that could land too late ("Try again in
 *          a minute"), and the opened campaign's link.
 * Version: 0.1.0
 * Sprint:  48 (lane qw)
 */
"use client";

import Link from "next/link";

import { Button } from "@/components/ui/button";
import { InfoTip } from "@/components/ui/info-tip";
import { Notice } from "@/components/ui/notice";
import { CAKE_COPY } from "../cake/copy";
import { ACTIONS } from "../entry/copy-failures";
import { ALREADY, DONE, TAKEN } from "../open-campaign/copy-sheet";
import { exactSol } from "../open-campaign/quote";
import { Failed, Signing } from "../open-campaign/sheet-steps";
import { usdcText } from "../usdc/money";
import { CAKE_OPEN } from "./copy";
import type { CakeFlow } from "./use-cake-open";

const CONTEXT = { owner: "the program", kind: CAKE_COPY.kind, phrase: CAKE_COPY.kindLong };

export function CakeOpenSteps(p: {
  flow: CakeFlow;
  sentence: string;
  answers: { first: string; second: string };
  onSign: () => void;
  onAgain: () => void;
  onCheck: () => void;
  onClose: () => void;
}) {
  const { flow } = p;
  if (flow.step === "review") {
    const { debit } = flow.ready;
    const most = `${exactSol(debit.maxTotal)} SOL${debit.usdc ? ` and ${usdcText(debit.usdc.maxUnits)} USDC` : ""}`;
    return (
      <div className="space-y-3 rounded-sm border border-line p-3 text-sm" data-testid="cake-open-review">
        <p className="font-semibold">{p.sentence}</p>
        <p className="text-muted">
          {p.answers.first} · {p.answers.second}
        </p>
        <p className="flex items-center gap-1.5">
          {CAKE_OPEN.debit(most)}
          <InfoTip label={CAKE_OPEN.debit(most)}>{CAKE_OPEN.debitTip}</InfoTip>
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={p.onClose}>
            {CAKE_OPEN.back}
          </Button>
          <Button onClick={p.onSign}>{CAKE_OPEN.sign}</Button>
        </div>
      </div>
    );
  }
  if (flow.step === "signing") return <Signing flow={flow} persists />;
  if (flow.step === "failed")
    return <Failed flow={flow} context={CONTEXT} onAgain={p.onAgain} onCheck={p.onCheck} onClose={p.onClose} />;
  if (flow.step === "timing")
    return (
      <Notice tone="info">
        <span className="flex items-center gap-1.5">
          {CAKE_OPEN.timing[0]}
          <InfoTip label={CAKE_OPEN.timing[0]}>{CAKE_OPEN.timing[1]}</InfoTip>
        </span>
      </Notice>
    );
  if (flow.step === "done" && flow.outcome.kind === "taken")
    return (
      <div className="space-y-2 text-sm" data-testid="cake-open-taken">
        <p className="font-semibold">{TAKEN.title}</p>
        <p>{TAKEN.text}</p>
        <Button onClick={p.onAgain}>{ACTIONS.again}</Button>
      </div>
    );
  if (flow.step === "done")
    return (
      <div className="space-y-2 text-sm" data-testid="cake-open-done">
        <p className="font-semibold">{flow.outcome.kind === "already" ? ALREADY.text : DONE.title}</p>
        <Link href={`/c/${flow.outcome.id}`} className="underline">
          {DONE.go}
        </Link>
      </div>
    );
  return null;
}

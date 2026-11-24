/**
 * Purpose: kind 19's opening after "Review and sign" (A-3, T17): the review, which says the prepared question, the one
 *          signed (its sentence, its two answers with the side YES backs first, its period, the manipulable line), the
 *          most the opening takes (SOL and USDC apart, with the rents that come back), the summary of the very bytes the
 *          wallet signs and the rule to reject anything else, as the main box's review does (Sprint 48's fix round, red
 *          team H1); the signing steps and a failure as the main box shows them (../open-campaign/sheet-steps.tsx); a
 *          preparation that could land too late, with Back and Try again (coordinator M1); and the opened campaign's
 *          link.
 * Version: 0.2.0 (Sprint 48's fix round: the review from the prepared question, the signed bytes' summary, the timing
 *          step's way out, the kind named by its format; 0.1.0)
 * Sprint:  48 (lane qw)
 */
"use client";

import Link from "next/link";

import { Button } from "@/components/ui/button";
import { InfoTip } from "@/components/ui/info-tip";
import { Notice } from "@/components/ui/notice";
import { ACTIONS } from "../entry/copy-failures";
import { ALREADY, DONE, SHEET, TAKEN } from "../open-campaign/copy-sheet";
import { exactSol } from "../open-campaign/quote";
import { Failed, Signing } from "../open-campaign/sheet-steps";
import { usdcText } from "../usdc/money";
import { CAKE_OPEN } from "./copy";
import type { CakeFlow } from "./flow";
import { questionWords } from "./words";

type ReviewFlow = Extract<CakeFlow, { step: "review" }>;

/** The review: the prepared question, its money and the signed bytes' summary. */
function Review({ flow, onSign, onBack }: { flow: ReviewFlow; onSign: () => void; onBack: () => void }) {
  const { debit, summary } = flow.ready;
  const words = questionWords(flow.question);
  const most = `${exactSol(debit.maxTotal)} SOL${debit.usdc ? ` and ${usdcText(debit.usdc.maxUnits)} USDC` : ""}`;
  return (
    <div className="space-y-3 rounded-sm border border-line p-3 text-sm" data-testid="cake-open-review">
      <p className="font-semibold" data-testid="cake-open-review-question">
        {words.sentence}
      </p>
      <p className="text-muted">
        {words.answers.first} · {words.answers.second} · {words.period}
      </p>
      {words.manipulable ? <p className="text-xs text-muted">{words.manipulable}</p> : null}
      <p className="flex items-center gap-1.5">
        {CAKE_OPEN.debit(most)}
        <InfoTip label={CAKE_OPEN.debit(most)}>{CAKE_OPEN.debitTip}</InfoTip>
      </p>
      <div>
        <h3 className="mb-1.5 text-xs font-semibold text-muted">{SHEET.bytes}</h3>
        <pre
          className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-sm bg-bg p-2.5 font-mono text-[11px] leading-relaxed"
          data-testid="cake-open-summary"
        >
          {summary.lines.join("\n")}
        </pre>
      </div>
      <ul className="list-disc space-y-1 pl-5 text-xs">
        <li>{SHEET.public}</li>
        <li className="font-semibold">{SHEET.walletDiffers}</li>
      </ul>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="secondary" onClick={onBack}>
          {CAKE_OPEN.back}
        </Button>
        <Button onClick={onSign}>{CAKE_OPEN.sign}</Button>
      </div>
    </div>
  );
}

export function CakeOpenSteps(p: {
  flow: CakeFlow;
  /** The kind's name by the draft's format [FD 2026-11-24], for a refusal's words. */
  kindName: string;
  onSign: () => void;
  onAgain: () => void;
  onCheck: () => void;
  onClose: () => void;
}) {
  const { flow } = p;
  if (flow.step === "review") return <Review flow={flow} onSign={p.onSign} onBack={p.onClose} />;
  if (flow.step === "signing") return <Signing flow={flow} persists />;
  if (flow.step === "failed") {
    const context = { owner: "the program", kind: p.kindName, phrase: `${p.kindName}, read from a Cake` };
    return <Failed flow={flow} context={context} onAgain={p.onAgain} onCheck={p.onCheck} onClose={p.onClose} />;
  }
  if (flow.step === "timing")
    return (
      <div className="space-y-2" data-testid="cake-open-timing">
        <Notice tone="info">
          <span className="flex items-center gap-1.5">
            {CAKE_OPEN.timing[0]}
            <InfoTip label={CAKE_OPEN.timing[0]}>{CAKE_OPEN.timing[1]}</InfoTip>
          </span>
        </Notice>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={p.onClose}>
            {CAKE_OPEN.back}
          </Button>
          <Button onClick={p.onAgain}>{CAKE_OPEN.tryAgain}</Button>
        </div>
      </div>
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

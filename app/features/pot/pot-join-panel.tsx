/**
 * Purpose: the join panel under a pot's answers (QUESTION-FORMATS-SPEC 1.0.5 sections 7.1 and 14; A-3; Sprint 50): the amount
 *          for the answer chosen with what that amount would receive if the answer won, as the pot stands (never a rate per
 *          SOL), then "Review", which prepares the join (./use-pot-join.ts) and shows the review drawn from what was prepared:
 *          the answer by its own text and the lines the wallet will show, read from the very bytes it signs, and "Sign in
 *          wallet" for exactly that message. The page keys the panel by answer, wallet and opening (./join-flow.ts) and the
 *          review is drawn only for the answer it was prepared for. After a landed join, "Join another answer". A refusal
 *          says the page's own words; any other failure its own short line by what is known of it, never the preparation's
 *          text (the privacy review, L1).
 * Version: 0.3.0 (Sprint 52: a typed guess's input on its grid; 0.2.0, Sprint 50's fix round: the quote by amount, the keyed panel, the answer named, a way on after a join; 0.1.0)
 * Sprint:  50 (lane qw); 52
 */
"use client";

import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { POT_COPY } from "./copy";
import { POT_FAILED, saidText } from "./copy-open";
import { GUESS } from "./guess-copy";
import { reviewOf, type JoinFlow } from "./join-flow";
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

/** What a step that is not the form, the review or the landing says: its notice, or `null`. */
function notice(flow: JoinFlow): string | null {
  switch (flow.step) {
    case "refused":
      return flow.why;
    case "failed":
      return saidText(POT_FAILED.prepared);
    case "declined":
      return saidText(POT_FAILED.declined);
    case "unsure":
      return saidText(POT_FAILED.unsure);
    case "signer":
      return saidText(POT_FAILED.signer);
    default:
      return null;
  }
}

export function PotJoinPanel(props: {
  pot: string;
  opening: string;
  answer: number;
  name: string;
  usdc: boolean;
  weightLines: string[];
  /** What the amount typed would receive if this answer won, as the pot stands; `null` for none. */
  quote: (amount: bigint) => { line: string; tip: string } | null;
  /**
   * A typed guess (Sprint 52): the panel asks for the guess too. `parse` decides what was typed (a value off the grid is refused, never
   * rounded); `mine` is the wallet's one guess when it has placed it, which it can only add money to. The quote is not drawn: where the
   * value lands decides what a guess pays.
   */
  guess?: {
    parse: (text: string) => { value: bigint } | { why: readonly [string, string] };
    mine: { guess: bigint; text: string } | null;
    /** A guess in the feed's own scale as people read it: the review says the guess read back from the prepared bytes, never the typed text. */
    show: (value: bigint) => string;
  };
  reload: () => void;
  onClose: () => void;
  /** Tells the page a preparation, a review or a send is under way, so the answers' buttons wait. */
  onBusy: (busy: boolean) => void;
}) {
  const { flow, wallet, review, sign, reset } = usePotJoin(props.pot, props.opening, props.answer, props.reload);
  const [text, setText] = useState("");
  const amount = unitsOf(text, props.usdc);
  const J = POT_COPY.join_;
  const shown = reviewOf(flow, { wallet, opening: props.opening, answer: props.answer });
  const busy = flow.step === "preparing" || flow.step === "sending" || shown !== null;
  const { onBusy } = props;
  useEffect(() => {
    onBusy(busy);
    return () => onBusy(false);
  }, [busy, onBusy]);
  const [guessText, setGuessText] = useState("");
  const typed = props.guess
    ? props.guess.mine
      ? { value: props.guess.mine.guess }
      : props.guess.parse(guessText)
    : null;
  const guessValue = typed && "value" in typed ? typed.value : undefined;
  const guessWhy = typed && "why" in typed && guessText.trim() !== "" ? `${typed.why[0]} ${typed.why[1]}` : null;
  const quote = amount === null || props.guess ? null : props.quote(amount);
  const said = notice(flow);
  return (
    <section className="panel grid gap-2" aria-label={props.guess ? GUESS.label : POT_COPY.join(props.name)}>
      <h2 className="panel-head">
        {props.guess ? (props.guess.mine ? GUESS.add : GUESS.place) : POT_COPY.join(props.name)}
      </h2>
      {props.weightLines.map((line) => (
        <p key={line} className="text-sm text-muted">
          {line}
        </p>
      ))}
      {shown ? (
        <div className="grid gap-2" data-testid="pot-review">
          <p className="text-sm font-semibold">
            {props.guess
              ? `${GUESS.label}: ${shown.ready.guess === null ? "unreadable" : props.guess.show(shown.ready.guess)}`
              : J.answerIs(shown.ready.answerName ?? `${shown.answer + 1}`)}
          </p>
          {props.guess && !props.guess.mine ? (
            <p className="text-sm text-muted" data-testid="guess-review-note">
              {GUESS.reviewNote[0]} {GUESS.reviewNote[1]}
            </p>
          ) : null}
          <p className="text-sm">{J.lead}</p>
          <ul className="grid gap-1 text-sm">
            {shown.ready.summary.lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <div className="flex gap-2">
            <Button onClick={() => void sign()}>{J.sign}</Button>
            <Button variant="secondary" onClick={reset}>
              {J.back}
            </Button>
          </div>
        </div>
      ) : flow.step === "landed" ? (
        <div className="grid gap-2">
          <Notice tone="info">{J.landed}</Notice>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={props.onClose}>
              {J.another}
            </Button>
          </div>
        </div>
      ) : (
        <div className="grid gap-2">
          {props.guess ? (
            <label className="grid gap-1 text-xs font-medium text-muted">
              {GUESS.label}
              <input
                inputMode="decimal"
                value={props.guess.mine ? props.guess.mine.text : guessText}
                readOnly={props.guess.mine !== null}
                onChange={(e) => setGuessText(e.target.value)}
                className="min-h-9 rounded-sm border border-line bg-transparent px-2 text-sm text-text"
              />
            </label>
          ) : null}
          {guessWhy ? <Notice tone="info">{guessWhy}</Notice> : null}
          <label className="grid gap-1 text-xs font-medium text-muted">
            {J.amount(props.usdc)}
            <input
              inputMode="decimal"
              value={text}
              onChange={(e) => setText(e.target.value)}
              className="min-h-9 rounded-sm border border-line bg-transparent px-2 text-sm text-text"
            />
          </label>
          {quote ? (
            <p className="text-sm" data-testid="pot-quote">
              {quote.line}. <span className="text-muted">{quote.tip}</span>
            </p>
          ) : null}
          {!wallet ? <p className="text-sm text-muted">{J.connect}</p> : null}
          {said ? <Notice tone="warn">{said}</Notice> : null}
          {flow.step === "preparing" || flow.step === "sending" ? (
            <p className="text-sm text-muted">{flow.step === "sending" ? J.signing : J.preparing}</p>
          ) : null}
          <div className="flex gap-2">
            <Button
              disabled={
                !wallet ||
                amount === null ||
                (props.guess !== undefined && guessValue === undefined) ||
                flow.step === "preparing" ||
                flow.step === "sending"
              }
              onClick={() => amount !== null && void review(amount, false, guessValue)}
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

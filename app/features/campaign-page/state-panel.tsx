/**
 * Purpose: what takes the entry panel's place once a campaign takes no entry (Sprint 12; BR-05, BR-10, BR-11, BR-25,
 *          BR-45): closed and why; in review with the result, the value read, the target, the account read and the
 *          clock of the campaign's own review window; contested with the payout paused and the new deadline (L-04);
 *          paid, with the split, the one-sided refund rule or the empty pot; voided with the public reason, the team's
 *          note when the void log has one, and what returns to whoever opened. Every state after the result says where to report a wrong one
 *          (L-13). The words are copy-states.ts; the values are states.ts, from the chain's time (A-7).
 * Version: 0.2.9 (Sprint 46's fix round: kinds 9 and 10's own void and met-late lines; 0.2.8, Sprint 46: a kind 9 or 10
 *          void's `observed` not shown as a value read (`observedShown`, ./states.ts); 0.2.7, Sprint 44: a void
 *          whose reason has no confirmed sentence says "Voided", nothing new; 0.2.6,
 *          Sprint 36 lane s36f1: a house split names Brot's house share, a no-entry void's opening fee follows
 *          its cause; 0.2.5, Sprint 34's review: the review rule in the campaign's own window; 0.2.4, Sprint 34: the
 *          campaign's own rates; 0.2.3, Sprint 23: the team read against the config's team; 0.2.0, Sprint 12)
 * Sprint:  12 (site: my entries and campaign states); 23; 34; 36
 */
"use client";

import { houseOpening, openedByTeam, teamOf, VoidReason } from "@brot/sdk/read";
import { SettleMode } from "@/lib/brot";
import { explorerAddress } from "@/lib/config";
import { PANEL } from "@/features/entry/copy";
import { useResultWord } from "@/features/cake/answer-names";
import { metLateOf, voidReasonOf } from "./copy-clock-stake";
import { clockText, REPORT, STATES } from "./copy-states";
import { utc, valueWithUnit } from "./format";
import type { PageData } from "./load";
import type { Proof } from "./proof";
import { observedShown, pageStateOf, type StateView } from "./states";
import { useCountdown } from "./use-countdown";
import type { VoidNote } from "./void-note";
import { cakeClosedLine } from "@/features/cake/view";

function ReviewClock({ state }: { state: Extract<StateView, { kind: "review" }> }) {
  const left = useCountdown(state.secondsLeft);
  return (
    <p className="m-0 flex flex-wrap items-baseline justify-between gap-2 text-sm">
      <span className="text-muted">{STATES.endsAt(utc(state.reviewEndsAt))}</span>
      <b className="font-display text-2xl tabular-nums" role="timer" aria-live="off">
        {left > 0n ? STATES.left(clockText(left)) : STATES.ended}
      </b>
    </p>
  );
}

/** L-13: where a wrong result is reported, #report-campaign on Discord since 2026-11-17: a plain link (no Discord
 *  script, K-10). Also on a settled campaign's page. */
export function Report() {
  return (
    <p className="m-0 border-t border-line pt-3 text-xs text-muted">
      {REPORT.text}{" "}
      <a href={REPORT.url} target="_blank" rel="noopener noreferrer" className="text-accent-soft hover:underline">
        {REPORT.link}
      </a>
    </p>
  );
}

const Line = ({ children }: { children: React.ReactNode }) => <p className="m-0 text-sm text-muted">{children}</p>;

function Body({ data, proof, state, note }: { data: PageData; proof: Proof; state: StateView; note: VoidNote | null }) {
  const c = data.campaign;
  const word = useResultWord();
  // Sprint 43: a pool-average campaign's prices per token, once the page read its pool.
  const asset = proof.kind === "average" ? (data.poolAsset ?? null) : null;
  const paidOpening = c.prizeLamports > 0n;
  switch (state.kind) {
    case "open":
      return null;
    case "closed":
      return (
        <>
          <Line>
            {state.because === "outcomeKnowable"
              ? STATES.closedKnowable
              : state.because === "epochStarted"
                ? (cakeClosedLine(c, data.metric) ?? STATES.closedEpoch)
                : STATES.closedOnTime(utc(c.entriesCloseAt))}
          </Line>
          <Line>{STATES.closedNext(utc(c.deadlineAt))}</Line>
        </>
      );
    case "review":
      return (
        <>
          <p className="m-0 font-semibold">
            {state.result === "VOID" ? STATES.voidRead : STATES.resultRead(word(state.result))}
          </p>
          {state.result === "VOID" && voidReasonOf(proof.kind, state.reason) ? (
            <Line>{voidReasonOf(proof.kind, state.reason)}</Line>
          ) : null}
          <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            {observedShown(proof.kind, state.result) ? (
              <>
                <dt className="text-muted">{STATES.valueRead}</dt>
                <dd className="m-0 tabular-nums">{valueWithUnit(proof.kind, state.observed, c.priceExponent, asset)}</dd>
              </>
            ) : null}
            <dt className="text-muted">{STATES.target}</dt>
            <dd className="m-0 tabular-nums">
              {proof.comparator} {valueWithUnit(proof.kind, c.target, c.priceExponent, asset)}
            </dd>
            <dt className="text-muted">{STATES.accountRead}</dt>
            <dd className="m-0 truncate">
              <a
                href={explorerAddress(c.metricAccount)}
                target="_blank"
                rel="noopener noreferrer"
                className="text-accent-soft hover:underline"
              >
                {c.metricAccount}
              </a>
            </dd>
          </dl>
          {state.metLate ? <Line>{metLateOf(proof.kind)}</Line> : null}
          <ReviewClock state={state} />
          <Line>{STATES.reviewRule(c.reviewWindowSecs)}</Line>
        </>
      );
    case "contested":
      return (
        <>
          <p className="m-0 font-semibold">{STATES.contestedText}</p>
          <Line>{STATES.contestEnds(utc(state.contestEndsAt))}</Line>
        </>
      );
    case "paid":
      return (
        <>
          {state.empty ? (
            <Line>
              {STATES.empty} {paidOpening ? STATES.emptyPaid : null}
            </Line>
          ) : state.mode === SettleMode.OneSided ? (
            <>
              <Line>{STATES.oneSided(c.oneSidedFeeBps)}</Line>
              {paidOpening ? <Line>{STATES.prizeBack}</Line> : null}
              {paidOpening ? <Line>{STATES.feeKeptOneSided}</Line> : null}
            </>
          ) : (
            <Line>
              {houseOpening(c)
                ? STATES.splitHouse(word(state.result), c.creatorShareBps)
                : STATES.split(word(state.result), openedByTeam(c, teamOf(data.config)) ? 0 : c.creatorShareBps)}
            </Line>
          )}
          {state.empty ? null : <Line>{state.allPaid ? STATES.allPaid : STATES.waiting}</Line>}
        </>
      );
    case "void":
      return (
        <>
          <p className="m-0 font-semibold">{voidReasonOf(proof.kind, state.reason) ?? STATES.void}</p>
          {note ? (
            <blockquote className="m-0 border-l-2 border-line pl-3 text-sm">
              <b className="block text-xs text-muted">{STATES.teamNote}</b>
              <span className="whitespace-pre-line">{note.text}</span>
            </blockquote>
          ) : null}
          {state.empty ? <Line>{STATES.empty}</Line> : <Line>{STATES.refunded}</Line>}
          {paidOpening ? <Line>{STATES.prizeBack}</Line> : null}
          {paidOpening ? (
            <Line>
              {state.reason === VoidReason.CreatorCancelled
                ? STATES.feeKeptCancel
                : state.house
                  ? STATES.feeRefunded
                  : STATES.feeKept}
            </Line>
          ) : null}
          {state.empty ? null : <Line>{state.allPaid ? STATES.allPaid : STATES.waiting}</Line>}
        </>
      );
  }
}

const TITLE: Record<StateView["kind"], (s: StateView, word: (r: string) => string) => string> = {
  open: () => PANEL.title,
  closed: () => STATES.closed,
  review: () => STATES.review,
  contested: () => STATES.contested,
  paid: (s, word) => STATES.paid(word((s as Extract<StateView, { kind: "paid" }>).result)),
  void: () => STATES.void,
};

export function StatePanel(props: { data: PageData; proof: Proof; entriesTaken: boolean; note: VoidNote | null }) {
  const state = pageStateOf(props.data.campaign, props.data.view, props.data.chain);
  const resolved = state.kind !== "open" && state.kind !== "closed";
  const word = useResultWord();
  return (
    <section aria-labelledby="state-title" className={`panel cp-card-state is-${state.kind}`} data-state={state.kind}>
      <h2 id="state-title" className="panel-head">
        {TITLE[state.kind](state, word)}
      </h2>
      {state.kind === "open" && !props.entriesTaken ? <Line>{PANEL.notTaken}</Line> : null}
      <Body data={props.data} proof={props.proof} state={state} note={props.note} />
      {resolved ? <Report /> : null}
    </section>
  );
}

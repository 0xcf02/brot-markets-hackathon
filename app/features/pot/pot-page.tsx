/**
 * Purpose: a pot's page (QUESTION-FORMATS-SPEC 1.0.5 section 14; Sprint 50): the question and its state, every answer with
 *          equal prominence in the question's own order (never sorted or hidden by money, an empty one included), each with
 *          its money, its share and what a unit entered now would receive, "Join <answer>" while entries are open, the
 *          notes under them (the F-07 note, "falls most", the opening prize's return), the time weight, the standing, the
 *          entry close and the wallet's own answers; the demonstration's sentence. The model (./model.ts) decides every
 *          word; this file only draws it. Shown only while the pot's format is on (./gate.ts).
 * Version: 0.1.0
 * Sprint:  50 (lane qw)
 */
"use client";

import { useState } from "react";

import { Notice } from "@/components/ui/notice";
import { Skeleton } from "@/components/ui/skeleton";
import { POT_COPY } from "./copy";
import { PotJoinPanel } from "./pot-join-panel";
import { potPageModel, type AnswerCard } from "./model";
import type { PotData } from "./load";

function Answer(props: { card: AnswerCard; tied: boolean; onJoin: (index: number) => void; chosen: boolean }) {
  const { card } = props;
  return (
    <li
      className={`rounded-sm border border-line p-3 ${props.chosen ? "border-accent" : ""}`}
      data-answer={card.index}
      data-empty={card.empty ? "true" : "false"}
    >
      <div className="flex items-baseline justify-between gap-3">
        <strong className="text-base">{card.name}</strong>
        <span className="num text-sm text-muted">
          {card.moneyText} · {card.percent}%
        </span>
      </div>
      {card.winner ? (
        <p className="mt-1 text-sm font-semibold">{props.tied ? POT_COPY.tied : POT_COPY.winner}</p>
      ) : null}
      {card.payLine ? <p className="mt-1 text-sm text-muted">{card.payLine}</p> : null}
      {card.mineText !== null ? <p className="mt-1 text-sm">{POT_COPY.yours(card.mineText)}</p> : null}
      {card.join ? (
        <button
          type="button"
          className="mt-2 text-sm font-semibold text-accent-soft"
          onClick={() => props.onJoin(card.index)}
        >
          {card.join}
        </button>
      ) : null}
    </li>
  );
}

export function PotPage({ data, reload, failed }: { data: PotData; reload: () => void; failed: boolean }) {
  const page = potPageModel({ pot: data.pot, cake: data.cake, chain: data.chain, entries: data.mine });
  const [chosen, setChosen] = useState<number | null>(null);
  return (
    <article className="grid gap-4" aria-labelledby="pot-title">
      <header className="panel">
        <p className="text-xs uppercase tracking-wide text-muted">
          {page.kind} · <span data-testid="pot-state">{page.stateWord}</span>
        </p>
        <h1 id="pot-title" className="text-xl font-semibold">
          {page.question}
        </h1>
        <p className="text-sm text-muted">{page.stateLine}</p>
        {page.demo ? <Notice tone="warn">{POT_COPY.demo}</Notice> : null}
        {failed ? <Notice tone="warn">{POT_COPY.stale}</Notice> : null}
      </header>
      <section className="panel" aria-label="Answers">
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {page.answers.map((card) => (
            <Answer key={card.index} card={card} tied={page.tied} chosen={chosen === card.index} onJoin={setChosen} />
          ))}
        </ul>
        <p className="mt-2 text-sm text-muted">{page.standing}</p>
        {page.mineLine ? <p className="text-sm">{page.mineLine}</p> : null}
        {page.progress ? <p className="text-sm text-muted">{page.progress}</p> : null}
      </section>
      {chosen !== null ? (
        <PotJoinPanel
          pot={data.address}
          answer={chosen}
          name={page.answers[chosen]?.name ?? ""}
          usdc={page.usdc}
          weightLines={page.weightLines}
          reload={reload}
          onClose={() => setChosen(null)}
        />
      ) : null}
      <section className="panel text-sm text-muted" aria-label="About this pot">
        <p>{page.closeLine}</p>
        {page.notes.map((note) => (
          <p key={note}>{note}</p>
        ))}
        {page.weightLines.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </section>
    </article>
  );
}

/** The page's own states while the pot is not drawn: nothing is shown for a hidden pot but the one line. */
export function PotWaiting({ status }: { status: "waiting" | "hidden" | "loading" | "missing" | "error" }) {
  if (status === "waiting" || status === "loading")
    return (
      <div className="grid gap-3" aria-busy="true">
        <Skeleton className="h-28" />
        <Skeleton className="h-64" />
      </div>
    );
  return (
    <Notice tone={status === "error" ? "warn" : "info"}>
      {status === "error" ? POT_COPY.unread : POT_COPY.notFound}
    </Notice>
  );
}

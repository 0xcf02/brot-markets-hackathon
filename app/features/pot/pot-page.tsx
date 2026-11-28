/**
 * Purpose: a pot's page (QUESTION-FORMATS-SPEC 1.0.5 section 14; Sprint 50): the question and its state, every answer with
 *          equal prominence in the question's own order (never sorted or hidden by money, an empty one included), each with
 *          its money, its share and what an entry of 1 SOL would receive as the pot stands, its change once the Cake read it,
 *          "Join <answer>" while entries are open (and not while a join is being prepared or signed), the notes under them
 *          (the F-07 note, "falls most", the opening prize's return), the time weight, the standing, the question's end and
 *          the effective entry close, the rent, the review's end or the backstop, and the wallet's own answers; the
 *          demonstration's sentence. The join panel is keyed by answer, wallet and opening. The model (./model.ts) decides
 *          every word; this file only draws it. Shown only while the pot's format is on (./gate.ts).
 * Version: 0.2.0 (Sprint 50's fix round: the keyed panel, the lines of the model, the winners and changes; 0.1.0)
 * Sprint:  50 (lane qw)
 */
"use client";

import { useEffect, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";

import { Notice } from "@/components/ui/notice";
import { Skeleton } from "@/components/ui/skeleton";
import { POT_COPY } from "./copy";
import { browserStore, prunePotRecords } from "./guard";
import { panelKey } from "./join-flow";
import { GuessSection } from "./guess-section";
import { guessPageModel, guessText, parseGuess } from "./guess-model";
import { PotJoinPanel } from "./pot-join-panel";
import { useGuessView } from "./use-guess-view";
import { potPageModel, potQuote, type AnswerCard } from "./model";
import type { PotData } from "./load";

function Answer(props: {
  card: AnswerCard;
  tied: boolean;
  onJoin: (index: number) => void;
  chosen: boolean;
  busy: boolean;
}) {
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
      ) : card.leading ? (
        <p className="mt-1 text-sm font-semibold">{POT_COPY.readWinner}</p>
      ) : null}
      {card.change ? <p className="mt-1 text-sm text-muted">{POT_COPY.change(card.change)}</p> : null}
      {card.payLine ? <p className="mt-1 text-sm text-muted">{card.payLine}</p> : null}
      {card.mineText !== null ? <p className="mt-1 text-sm">{POT_COPY.yours(card.mineText)}</p> : null}
      {card.join ? (
        <button
          type="button"
          className="mt-2 text-sm font-semibold text-accent-soft disabled:opacity-50"
          disabled={props.busy}
          onClick={() => props.onJoin(card.index)}
        >
          {card.join}
        </button>
      ) : null}
    </li>
  );
}

export function PotPage({ data, reload, failed }: { data: PotData; reload: () => void; failed: boolean }) {
  const { publicKey } = useWallet();
  const wallet = publicKey?.toBase58() ?? null;
  const page = potPageModel({ pot: data.pot, cake: data.cake, chain: data.chain, entries: data.mine, pace: data.pace });
  // A typed guess (Sprint 52) has no answers: its own section and its one panel stand in their place.
  const guess = guessPageModel({ pot: data.pot, cake: data.cake, chain: data.chain, entries: data.mine });
  const read = useGuessView(data.address, undefined, guess !== null, data.pot.entryCount);
  const [chosen, setChosen] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  // A record of a join kept in this browser is dropped a day after it was saved (privacy, the fix round).
  useEffect(() => prunePotRecords(browserStore(), Date.now()), []);
  const opening = data.pot.opensAt.toString();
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
      {guess ? <GuessSection page={guess} read={read} /> : null}
      {guess ? null : (
        <section className="panel" aria-label="Answers">
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {page.answers.map((card) => (
              <Answer
                key={card.index}
                card={card}
                tied={page.tied}
                chosen={chosen === card.index}
                busy={busy}
                onJoin={setChosen}
              />
            ))}
          </ul>
          {page.payTip ? <p className="mt-2 text-sm text-muted">{page.payTip}</p> : null}
          <p className="mt-2 text-sm text-muted">{page.standing}</p>
          {page.mineLine ? <p className="text-sm">{page.mineLine}</p> : null}
          {page.progress ? <p className="text-sm text-muted">{page.progress}</p> : null}
        </section>
      )}
      {guess && guess.open ? (
        <PotJoinPanel
          key={panelKey({ answer: 0, wallet, opening })}
          pot={data.address}
          opening={opening}
          answer={0}
          name=""
          usdc={page.usdc}
          weightLines={page.weightLines}
          quote={() => null}
          guess={{
            parse: (text) => parseGuess(text, guess.grid),
            mine: guess.mine ? { guess: guess.mine.guess, text: guess.mine.text } : null,
            show: (value) => guessText(value, guess.grid.exponent),
          }}
          reload={reload}
          onClose={reload}
          onBusy={setBusy}
        />
      ) : null}
      {chosen !== null ? (
        <PotJoinPanel
          key={panelKey({ answer: chosen, wallet, opening })}
          pot={data.address}
          opening={opening}
          answer={chosen}
          name={page.answers[chosen]?.name ?? ""}
          usdc={page.usdc}
          weightLines={page.weightLines}
          quote={(amount) =>
            potQuote({
              pot: data.pot,
              chain: data.chain,
              answer: chosen,
              amount,
              name: page.answers[chosen]?.name ?? "",
            })
          }
          reload={reload}
          onClose={() => setChosen(null)}
          onBusy={setBusy}
        />
      ) : null}
      <section className="panel text-sm text-muted" aria-label="About this pot">
        <p>{page.endsLine}</p>
        <p>{page.closeLine}</p>
        {page.measuredLine ? <p>{page.measuredLine}</p> : null}
        {page.reviewLine ? <p>{page.reviewLine}</p> : null}
        {/* A guess page says its own backstop once, in its section (./guess-section.tsx). */}
        {guess ? null : page.backstopLine ? <p>{page.backstopLine}</p> : null}
        {page.notes.map((note) => (
          <p key={note}>{note}</p>
        ))}
        <p>{page.rentLine}</p>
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

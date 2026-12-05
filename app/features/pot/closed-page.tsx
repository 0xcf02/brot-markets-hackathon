/**
 * Purpose: a closed pot's page (QUESTION-FORMATS-SPEC 1.0.5 sections 7.4, 7.9 and 14; Sprint 51): the question and its state,
 *          every answer with equal prominence in the question's own order (never sorted or hidden by money), the winners marked
 *          once the result is final, each subject's change where both records are final, what was paid out, and the
 *          demonstration's sentence. No "Join", no price, no figure of what an entry would receive, and nothing of a wallet: the
 *          route that feeds it names none. The model (./closed-model.ts) decides every word; this file only draws it. Shown only
 *          while the pot's format is on (./closed-load.ts, ./gate.ts).
 * Version: 0.2.0 (Sprint 52: the wallet's own win, the Victory Screen for a pot, ../victory/pot-win-box.tsx; 0.1.0)
 * Sprint:  51 (lane qw); 52
 */
import { Notice } from "@/components/ui/notice";
import { PotWinBox } from "@/features/victory/pot-win-box";
import { POT_COPY } from "./copy";
import { closedPotModel, type ClosedAnswer } from "./closed-model";
import type { ClosedData } from "./closed-load";

function Answer({ card, tied }: { card: ClosedAnswer; tied: boolean }) {
  return (
    <li
      className="rounded-sm border border-line p-3"
      data-answer={card.index}
      data-winner={card.winner ? "true" : "false"}
    >
      <div className="flex items-baseline justify-between gap-3">
        <strong className="text-base">{card.name}</strong>
        <span className="num text-sm text-muted">
          {card.moneyText} · {card.percent}%
        </span>
      </div>
      {card.winner ? <p className="mt-1 text-sm font-semibold">{tied ? POT_COPY.tied : POT_COPY.winner}</p> : null}
      {card.change ? <p className="mt-1 text-sm text-muted">{POT_COPY.change(card.change)}</p> : null}
    </li>
  );
}

export function ClosedPotPage({ data }: { data: ClosedData }) {
  const page = closedPotModel(data.answer, data.now);
  return (
    <article className="grid gap-4" aria-labelledby="pot-title" data-closed="true">
      <header className="panel">
        <p className="text-xs uppercase tracking-wide text-muted">
          {page.kind} · <span data-testid="pot-state">{page.stateWord}</span>
        </p>
        <h1 id="pot-title" className="text-xl font-semibold">
          {page.question}
        </h1>
        <p className="text-sm text-muted">{page.stateLine}</p>
        {page.demo ? <Notice tone="warn">{page.demo}</Notice> : null}
      </header>
      <section className="panel" aria-label={page.guess ? "Guesses" : "Answers"}>
        {page.guess ? (
          <div className="grid gap-1" data-testid="closed-guess">
            {page.guess.measuredLine ? <p className="text-sm font-semibold">{page.guess.measuredLine}</p> : null}
            {page.guess.radiusLine ? (
              <p className="text-sm">
                {page.guess.radiusLine[0]} <span className="text-muted">{page.guess.radiusLine[1]}</span>
              </p>
            ) : null}
            {page.guess.winnersLine ? <p className="text-sm">{page.guess.winnersLine}</p> : null}
          </div>
        ) : (
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {page.answers.map((card) => (
              <Answer key={card.index} card={card} tied={page.tied} />
            ))}
          </ul>
        )}
        <p className="mt-2 text-sm text-muted">{page.standing}</p>
        {page.paidLine ? <p className="text-sm">{page.paidLine}</p> : null}
      </section>
      <PotWinBox pot={data.answer} />
      <section className="panel text-sm text-muted" aria-label="About this pot">
        <p>{page.endsLine}</p>
        {page.measuredLine ? <p>{page.measuredLine}</p> : null}
        {page.closedLine ? <p>{page.closedLine}</p> : null}
        {page.notes.map((note) => (
          <p key={note}>{note}</p>
        ))}
      </section>
    </article>
  );
}

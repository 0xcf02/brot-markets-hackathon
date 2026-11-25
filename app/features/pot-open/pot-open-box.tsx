/**
 * Purpose: the pot's creation box on /open (QUESTION-FORMATS-SPEC 1.0.5 sections 6.4, 6.5, 7.1 and 14; Sprint 50): any wallet
 *          opens a question with three to eight answers ("which rises most", "which falls most") or in ranges, paid at a tier
 *          in SOL, through `preparePotOpening`. It says the question, what it locks in rent and that it comes back, that the
 *          opening prize goes back to whoever paid it when nobody is right, the time weight's sentence and, for "falls
 *          most", the smallest change. **Nothing of it is on the page, and it reads nothing, while no pot format is on**, off
 *          devnet, for a public wallet while no source of a pot is public, or before the config is read (../pot/gate.ts
 *          `potBoxOpen`). Once "Review and sign" is pressed the form is frozen and the review is drawn from the prepared
 *          opening, the very message the wallet signs.
 * Version: 0.1.0
 * Sprint:  50 (lane qw)
 */
"use client";

import { formatSol, formatUtc } from "@brot/sdk/read";
import { DEFAULT_POT_OPENING_RENTS } from "@brot/sdk/tx";

import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { POT_COPY } from "../pot/copy";
import { deadlineOf, priceChoices, type PotDraft, type PotShape } from "./question";
import { usePotOpen } from "./use-pot-open";

const SHAPES: { shape: PotShape; label: string }[] = [
  { shape: "rises", label: "Which rises most" },
  { shape: "falls", label: "Which falls most" },
  { shape: "ranges", label: "Where a price closes" },
  { shape: "slot", label: "Where the network's pace lands" },
];

const FIELD = "min-h-9 rounded-sm border border-line bg-transparent px-2 text-sm text-text";

function Fields({ draft, set }: { draft: PotDraft; set: (d: PotDraft) => void }) {
  const ranges = draft.shape === "ranges";
  const slot = draft.shape === "slot";
  const toggle = (symbol: string) =>
    set({
      ...draft,
      tickers: draft.tickers.includes(symbol) ? draft.tickers.filter((s) => s !== symbol) : [...draft.tickers, symbol],
    });
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap gap-3 text-sm">
        {SHAPES.map((s) => (
          <label key={s.shape} className="flex cursor-pointer items-center gap-1.5">
            <input
              type="radio"
              name="pot-shape"
              checked={draft.shape === s.shape}
              onChange={() => set({ ...draft, shape: s.shape })}
            />
            {s.label}
          </label>
        ))}
      </div>
      {slot ? null : (
        <fieldset className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
          <legend className="text-xs text-muted">{ranges ? "Price" : "Prices (3 to 8)"}</legend>
          {priceChoices().map((c) => (
            <label key={c.symbol} className="flex cursor-pointer items-center gap-1">
              <input
                type={ranges ? "radio" : "checkbox"}
                name="pot-ticker"
                checked={draft.tickers.includes(c.symbol)}
                onChange={() => (ranges ? set({ ...draft, tickers: [c.symbol] }) : toggle(c.symbol))}
              />
              {c.name}
            </label>
          ))}
        </fieldset>
      )}
      {slot ? null : (
        <label className="grid gap-1 text-xs text-muted">
          Days to the deadline
          <input
            value={draft.days}
            inputMode="numeric"
            onChange={(e) => set({ ...draft, days: e.target.value })}
            className={`${FIELD} w-24`}
          />
        </label>
      )}
      {ranges || slot ? (
        <label className="grid gap-1 text-xs text-muted">
          {slot ? POT_COPY.open.boundsMs : POT_COPY.open.boundsUsd}
          <input value={draft.bounds} onChange={(e) => set({ ...draft, bounds: e.target.value })} className={FIELD} />
        </label>
      ) : null}
    </div>
  );
}

export function PotOpenBox() {
  const box = usePotOpen();
  const { flow, draft, question, chain, wallet } = box;
  const editing = flow.step === "idle" || flow.step === "preparing";
  // An attempt under way keeps its step on the page, the box closed meanwhile or not.
  if (editing && (!box.open || !chain)) return null;
  const deadline =
    question && "ask" in question
      ? question.ask.deadlineAt
      : chain
        ? deadlineOf(chain.unixTimestamp, draft.days)
        : null;
  const ready = wallet !== null && question !== null && !("gap" in question) && flow.step === "idle";
  return (
    <section className="mt-8 space-y-4 rounded-md border border-line bg-panel p-4" data-testid="pot-open-box">
      <header className="space-y-1">
        <h2 className="font-display text-2xl font-bold">{POT_COPY.open.title}</h2>
        <p className="text-sm text-muted">{POT_COPY.open.lede}</p>
      </header>
      {flow.step === "review" ? (
        <div className="grid gap-2" data-testid="pot-open-review">
          <p className="text-sm">{POT_COPY.join_.lead}</p>
          <ul className="grid gap-1 text-sm">
            {flow.ready.summary.lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <div className="flex gap-2">
            <Button onClick={() => void box.sign()}>{POT_COPY.join_.sign}</Button>
            <Button variant="secondary" onClick={box.reset}>
              {POT_COPY.join_.back}
            </Button>
          </div>
        </div>
      ) : flow.step === "landed" ? (
        <Notice tone="info">
          {POT_COPY.open.landed}{" "}
          <a className="underline" href={`/p/${flow.pot}`}>
            {POT_COPY.open.view}
          </a>
        </Notice>
      ) : (
        <>
          <div inert={flow.step !== "idle"} className="grid gap-3">
            <Fields draft={draft} set={box.setDraft} />
            <div className="grid gap-1 text-sm text-muted" data-testid="pot-open-preview">
              {deadline !== null ? <p>{`${POT_COPY.closeLabel}: ${formatUtc(deadline)}`}</p> : null}
              <p>{POT_COPY.rent(formatSol(DEFAULT_POT_OPENING_RENTS))}</p>
              <p>{POT_COPY.prizeBack}</p>
              <p>{POT_COPY.weight()}</p>
              {draft.shape === "falls" ? <p>{POT_COPY.fallsMost}</p> : null}
              {draft.shape === "slot" ? <p>{POT_COPY.paceNote}</p> : null}
              {draft.shape === "slot" ? <p>{POT_COPY.slotLock}</p> : null}
              {draft.shape === "ranges" || draft.shape === "slot" ? <p>{POT_COPY.rangeRule}</p> : null}
            </div>
          </div>
          {question && "gap" in question ? <Notice tone="info">{POT_COPY.open.gaps[question.gap]}</Notice> : null}
          {flow.step === "refused" ? <Notice tone="warn">{flow.why}</Notice> : null}
          {flow.step === "failed" ? <Notice tone="warn">{`${POT_COPY.failed} ${POT_COPY.failedTip}`}</Notice> : null}
          {flow.step === "sending" ? <p className="text-sm text-muted">{POT_COPY.join_.signing}</p> : null}
          <div className="flex flex-wrap items-center justify-end gap-2">
            {wallet === null ? <span className="text-xs text-muted">{POT_COPY.open.connect}</span> : null}
            <Button disabled={!ready} onClick={() => void box.review()}>
              {flow.step === "preparing" ? POT_COPY.join_.preparing : POT_COPY.open.review}
            </Button>
          </div>
        </>
      )}
    </section>
  );
}

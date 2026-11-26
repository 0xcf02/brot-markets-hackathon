/**
 * Purpose: the pot's creation box on /open (QUESTION-FORMATS-SPEC 1.0.5 sections 3.4, 6.4, 6.5, 7.1 and 14; Sprint 50): any
 *          wallet opens a question with three to eight answers ("which rises most", "which falls most") or in ranges, paid at
 *          a tier in SOL, or in USDC while the config's USDC switch is on (./pot-money.tsx), through `preparePotOpening`. It offers only the shapes whose format is on and whose source is public
 *          for the wallet (./plan.ts), and says the question's end and when entries really close, what it locks in rent and
 *          that it comes back, that the opening prize goes back to whoever paid it when nobody is right, the time weight's
 *          sentence and, for "falls most", the smallest change. **Nothing of it is on the page, and it reads nothing, while no
 *          shape is offered** (no pot format on, off devnet, no source public for a public wallet, or before the config is
 *          read). Once "Review and sign" is pressed the form is frozen and the review is drawn from the prepared opening, the
 *          very message the wallet signs, with the bounds read back in the units typed; after a refusal or a failure the form
 *          is editable again (the way back).
 * Version: 0.2.0 (Sprint 50's fix round: the offered shapes, the effective close, the way back, the bounds read back)
 * Sprint:  50 (lane qw)
 */
"use client";

import { formatSol, SubjectSource } from "@brot/sdk/read";
import { DEFAULT_POT_OPENING_RENTS } from "@brot/sdk/tx";

import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { POT_COPY } from "../pot/copy";
import { POT_FAILED, saidText } from "../pot/copy-open";
import type { PotShape } from "../pot/gate";
import { closesOf, isEditing } from "./plan";
import { PotMoney } from "./pot-money";
import { priceChoices, type PotDraft } from "./question";
import { usePotOpen } from "./use-pot-open";

const SHAPE_LABELS: Record<PotShape, string> = {
  rises: "Which rises most",
  falls: "Which falls most",
  ranges: "Where a price closes",
  slot: "Where the network's pace lands",
};

const FIELD = "min-h-9 rounded-sm border border-line bg-transparent px-2 text-sm text-text";

function Fields(props: { draft: PotDraft; set: (d: PotDraft) => void; offered: PotShape[] }) {
  const { draft, set } = props;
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
        {props.offered.map((shape) => (
          <label key={shape} className="flex cursor-pointer items-center gap-1.5">
            <input
              type="radio"
              name="pot-shape"
              checked={draft.shape === shape}
              onChange={() => set({ ...draft, shape })}
            />
            {SHAPE_LABELS[shape]}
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
  const { flow, draft, question, chain, wallet, plan, config } = box;
  const editing = isEditing(flow.step) || flow.step === "preparing";
  // An attempt under way keeps its step on the page, the box closed meanwhile or not.
  if (editing && (!box.open || !chain || plan.shape === null)) return null;
  const ask = question && "ask" in question ? question.ask : null;
  const clock = ask?.subjects[0]?.source === SubjectSource.Clock;
  const closes = config && chain && ask ? closesOf(config, chain, ask, clock, box.world?.pace ?? null) : null;
  const ready = wallet !== null && question !== null && !("gap" in question) && isEditing(flow.step);
  const said =
    flow.step === "refused"
      ? flow.why
      : flow.step === "failed"
        ? saidText(POT_FAILED.prepared)
        : flow.step === "declined"
          ? saidText(POT_FAILED.declined)
          : flow.step === "unsure"
            ? saidText(POT_FAILED.unsure)
            : null;
  return (
    <section className="mt-8 space-y-4 rounded-md border border-line bg-panel p-4" data-testid="pot-open-box">
      <header className="space-y-1">
        <h2 className="font-display text-2xl font-bold">{POT_COPY.open.title}</h2>
        <p className="text-sm text-muted">{POT_COPY.open.lede(plan.offered)}</p>
      </header>
      {flow.step === "review" ? (
        <div className="grid gap-2" data-testid="pot-open-review">
          <p className="text-sm">{POT_COPY.join_.lead}</p>
          {flow.bounds ? <p className="text-sm font-semibold">{POT_COPY.open.boundsAre(flow.bounds)}</p> : null}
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
          <div inert={flow.step === "preparing" || flow.step === "sending"} className="grid gap-3">
            <Fields draft={draft} set={box.setDraft} offered={plan.offered} />
            <PotMoney config={config} draft={draft} set={box.setDraft} />
            <div className="grid gap-1 text-sm text-muted" data-testid="pot-open-preview">
              {closes ? <p>{closes.ends}</p> : null}
              {closes ? <p>{closes.closes}</p> : null}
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
          {said ? <Notice tone="warn">{said}</Notice> : null}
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

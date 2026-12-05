/**
 * Purpose: kind 19's creation box on /open (QUESTION-FORMATS-SPEC 1.0.4 sections 4.1, 6.2, 6.3, 7.1 and 14; Sprint 47's
 *          open item 3): any wallet opens a two-answer campaign from the closed list the program accepts, a duel or an
 *          Above or Below line, on the feeds Brot records on devnet or on stake pools, at a tier, in SOL or (while its
 *          switch is on) USDC, through `prepareCakeOpening`: the Cake and the campaign in one transaction. It shows the
 *          question's sentence, its two answers (never YES or NO), the period, a pool question's earliest end, the
 *          manipulable sentence on a pool question, what the draft lacks and `cake_create`'s and the opening's refusal
 *          before review. **Nothing of it is on the page, and it reads nothing, while bit 19 is off**, off devnet, while
 *          kind 19 is not public (but for the house opener), or before the main box has read the config (./reads.ts
 *          `cakeBoxOpen`). Once "Review and sign" is pressed the form is frozen, and the review says the prepared
 *          question, the one signed (Sprint 48's fix round, red team H1); an attempt under way keeps its step on the
 *          page even if the box closes meanwhile (red team L8).
 * Version: 0.2.0 (Sprint 48's fix round: frozen form, review from the prepared question, the public bits, the earliest
 *          end, the kind's names; 0.1.0)
 * Sprint:  48 (lane qw)
 */
"use client";

import { formatUtc, type GlobalConfig } from "@brot/sdk/read";

import { Button } from "@/components/ui/button";
import { InfoTip } from "@/components/ui/info-tip";
import { Notice } from "@/components/ui/notice";
import { CAKE_COPY } from "../cake/copy";
import { pct } from "../entry/copy";
import type { KnownName } from "../open-campaign/names";
import { TIERS } from "../open-campaign/copy-v5";
import { CURRENCY } from "../usdc/copy-usdc";
import { usdcOn } from "../usdc/switches";
import { CakeFields, ShapePicker, type SetDraft } from "./cake-open-fields";
import { CakeOpenSteps } from "./cake-open-steps";
import { CAKE_OPEN, GAPS, refusalSaid, type Said } from "./copy";
import { deadlineOf, isPools, specOf, type CakeDraft } from "./question";
import { useCakeOpen } from "./use-cake-open";
import { draftAnswers, draftManipulable, draftPeriod, draftSentence, earliestPoolEnd } from "./words";

const SaidLine = ({ said, tone }: { said: Said; tone: "info" | "warn" }) => (
  <Notice tone={tone}>
    <span className="flex items-center gap-1.5">
      {said[0]}
      <InfoTip label={said[0]}>{said[1]}</InfoTip>
    </span>
  </Notice>
);

/** The tier and the currency: the config's three tiers, SOL or USDC while its switch is on. */
function MoneyPick({ draft, setDraft, config }: { draft: CakeDraft; setDraft: SetDraft; config: GlobalConfig | null }) {
  const tiers = config ? config.tiers.tiers.slice(0, config.tiers.count) : [];
  const currencies = usdcOn(config) ? (["sol", "usdc"] as const) : (["sol"] as const);
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm" data-testid="cake-open-money">
      {tiers.map((t, slot) => (
        <label key={slot} className="flex cursor-pointer items-center gap-1.5" title={TIERS.prize(t.prizeBps)}>
          <input
            type="radio"
            name="cake-tier"
            checked={draft.tier === slot + 1}
            onChange={() => setDraft((d) => ({ ...d, tier: slot + 1 }))}
            className="size-4 accent-[var(--accent)]"
          />
          <b>{TIERS.names[slot]}</b> {TIERS.price(t.priceUsd)} · {pct(t.prizeBps)}
        </label>
      ))}
      {currencies.length > 1
        ? currencies.map((c) => (
            <label key={c} className="flex cursor-pointer items-center gap-1.5">
              <input
                type="radio"
                name="cake-currency"
                checked={draft.currency === c}
                onChange={() => setDraft((d) => ({ ...d, currency: c }))}
                className="size-4 accent-[var(--accent)]"
              />
              {c === "usdc" ? CURRENCY.usdc : CURRENCY.sol}
            </label>
          ))
        : null}
    </div>
  );
}

export function CakeOpenBox({ pools }: { pools: KnownName[] }) {
  const box = useCakeOpen();
  const { open, world, offered, draft: shown, setDraft, built, question, refusal, wallet, flow } = box;
  const editing = flow.step === "idle" || flow.step === "preparing";
  // An attempt under way keeps its step on the page, the box closed meanwhile or not (red team L8).
  if (editing && (!open || !world || offered.length === 0)) return null;
  const deadline = world ? deadlineOf(world.chain.unixTimestamp, shown.days) : null;
  const epochs = built && "epochs" in built ? built.epochs : undefined;
  const gap = built && "gap" in built ? built.gap : null;
  const period = draftPeriod(shown, deadline, epochs);
  const earliest = world?.pace && isPools(shown.shape) ? earliestPoolEnd(world.chain, world.pace) : null;
  const ready = wallet !== null && question !== null && box.poolsRead && refusal === null && flow.step === "idle";
  const kindName = CAKE_COPY.kindOf(specOf(shown.shape).format);
  return (
    <section className="mt-8 space-y-4 rounded-md border border-line bg-panel p-4" data-testid="cake-open-box">
      <header className="space-y-1">
        <h2 className="font-display text-2xl font-bold">{CAKE_OPEN.title}</h2>
        <p className="flex items-center gap-1.5 text-sm text-dim">
          {CAKE_OPEN.lede}
          <InfoTip label={CAKE_OPEN.title}>{CAKE_OPEN.ledeTip}</InfoTip>
        </p>
      </header>
      {world && flow.step !== "review" ? (
        // Frozen on every step but the idle one: what was prepared is what is signed (red team H1).
        <div inert={flow.step !== "idle"} className="space-y-4" data-testid="cake-open-form">
          <ShapePicker offered={offered} draft={shown} setDraft={setDraft} />
          <CakeFields draft={shown} setDraft={setDraft} pools={pools} />
          <MoneyPick draft={shown} setDraft={setDraft} config={world.config} />
          <div className="space-y-1 text-sm" data-testid="cake-open-preview">
            <p className="font-semibold">{draftSentence(shown, deadline, epochs)}</p>
            <p className="text-muted">
              {draftAnswers(shown).first} · {draftAnswers(shown).second}
              {period ? ` · ${period}` : ""}
            </p>
            {earliest !== null ? <p className="text-xs text-muted">{CAKE_OPEN.earliest(formatUtc(earliest))}</p> : null}
            {draftManipulable(shown) ? <p className="text-xs text-muted">{draftManipulable(shown)}</p> : null}
          </div>
        </div>
      ) : null}
      {!editing ? null : gap ? (
        <SaidLine said={GAPS[gap]} tone="info" />
      ) : refusal ? (
        <SaidLine said={refusalSaid(refusal)} tone="warn" />
      ) : null}
      {editing ? (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {wallet === null ? <span className="text-xs text-muted">{CAKE_OPEN.connect}</span> : null}
          <Button disabled={!ready} onClick={() => void box.review()}>
            {flow.step === "preparing" ? CAKE_OPEN.preparing : CAKE_OPEN.review}
          </Button>
        </div>
      ) : (
        <CakeOpenSteps
          flow={flow}
          kindName={kindName}
          onSign={() => void box.sign()}
          onAgain={() => (box.reset(), void box.review())}
          onCheck={() => flow.step === "failed" && flow.resume && void box.resume(flow.resume)}
          onClose={box.reset}
        />
      )}
    </section>
  );
}

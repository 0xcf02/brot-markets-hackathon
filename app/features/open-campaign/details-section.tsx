/**
 * Purpose: section 2 of the creation box, "Details" (spec 3.12): the sentence as it fills (template v1, with its gaps),
 *          then the kind's typed slots, each a labelled field and never an inline blank: for a price, the listed Pyth
 *          feeds with their state read live and the direction; for the other kinds, the account slot; the target in
 *          the kind's unit with the value now; the epoch on the epoch kinds; and the deadline, in the visitor's own time
 *          with its UTC moment and when entries close. Each slot shows its own messages; the help and the gaps are in the
 *          kind's own words and unit. A graduation campaign's target is not typed: its curve's threshold, read-only.
 *          Since Sprint 43 the accepted curve's or pool's token under its slot: icon, ticker and mint (TokenLabel); a
 *          pool-average campaign's direction, target per token in its pool's quote, the pool's facts, and (0.4.1, §7.4)
 *          its token found by its ticker above the slot (PoolSearch).
 * Version: 0.4.1 (the search; 0.4.0, the pool average; 0.3.1, the token's label; 0.3.0, the sixth kind; 0.2.0, S19)
 * Sprint:  19 (site: open a campaign); the sixth kind's site; 43
 */
"use client";

import { useId } from "react";

import { Card } from "@/components/ui/card";
import type { SentencePart } from "../campaigns/sentence";
import { PoolSearch } from "../token-search/pool-search";
import { TokenLabel } from "../tokens/token-label";
import type { TokenRef } from "../tokens/token-ref";
import { BOX, KIND_WORDS, SLOTS } from "./copy";
import { issuesAt, type BoxCheck } from "./check";
import { AccountSlot } from "./account-slot";
import { CurveTarget } from "./curve-target";
import { DeadlineSlot } from "./deadline-slot";
import { DirectionSlot } from "./direction-slot";
import { UpOrDown } from "./up-or-down";
import { POOL_SLOT } from "./copy-pool";
import type { PoolRead } from "./pool-check";
import { PoolFacts } from "./pool-facts";
import type { PoolUnit } from "./pool-target";
import { FeedPicker } from "./feed-picker";
import type { Draft } from "./draft";
import { IssueList } from "./issue-list";
import { templateOf } from "./kinds";
import type { KnownName } from "./names";
import type { FeedOption, SlotRead } from "./preview";
import { isFeedKind } from "../campaign-page/proof";

type Gap = Exclude<SentencePart, string>["slot"];

const Sentence = ({ parts, gap }: { parts: SentencePart[]; gap: (slot: Gap) => string }) => (
  <p className="font-display text-xl font-bold leading-snug" aria-live="polite">
    {parts.map((p, i) =>
      typeof p === "string" ? (
        <span key={i}>{p}</span>
      ) : p.value ? (
        <b key={i} className="underline decoration-accent underline-offset-4">
          {p.value}
        </b>
      ) : (
        <span key={i} className="rounded-sm border border-dashed border-line-strong px-1.5 text-base text-muted">
          {gap(p.slot)}
        </span>
      ),
    )}
  </p>
);

export function DetailsSection(p: {
  draft: Draft;
  setDraft: (change: (d: Draft) => Draft) => void;
  check: BoxCheck | null;
  parts: SentencePart[];
  feeds: FeedOption[];
  slotRead: SlotRead;
  names: KnownName[];
  valueNow: string | null;
  chainNow: bigint | null;
  epochNow: bigint | null;
  entriesClose: bigint | null;
  onCheckAgain: () => void;
  /** Sprint 43: the token of the accepted account (a curve's or a pool's), once read; shown under the slot. */
  token?: TokenRef | null;
  /** Catalogue V3: the feed's price now as the box takes it, for "up or down" on a closing-price campaign. */
  priceNowInput?: string | null;
  /** Sprint 43: a pool-average campaign's pool as accepted, its unit, and the distance its target keeps (bps). */
  pool?: { read: PoolRead | null; unit: PoolUnit | null; distanceBps: number | null };
}) {
  const id = useId();
  const { draft, setDraft, check } = p;
  const t = templateOf(draft.kind);
  const at = (place: Parameters<typeof issuesAt>[1]) => (check ? issuesAt(check, place) : []);
  const directed = isFeedKind(draft.kind) || draft.kind === "average";
  const below = draft.kind === "burn" || (directed && draft.direction === "below");
  const setDirection = (v: Draft["direction"]) => setDraft((d) => ({ ...d, direction: v }));
  const setAccount = (account: string) => setDraft((d) => ({ ...d, account, target: "" }));
  const unit = draft.kind === "average" ? (p.pool?.unit ?? null) : null;
  const slotSaysWhy = p.slotRead.status === "read" && p.slotRead.state.state !== "ok";
  // The gaps in the kind's own words: "token mint", "DAMM v2 pool", "stake pool", "vote account" (S19).
  const gap = (slot: Gap) => (slot === "account" ? KIND_WORDS[draft.kind].phrase : SLOTS.gap[slot]);
  return (
    <Card as="section" aria-labelledby={`${id}-h`} className="space-y-4 p-4 [grid-area:details]">
      <h2 id={`${id}-h`} className="op-h">
        <span className="op-n" aria-hidden="true">
          2
        </span>
        {BOX.details}
      </h2>
      <div className="rounded-sm bg-raised p-3">
        <span className="text-xs font-medium text-muted">{SLOTS.sentence}</span>
        <Sentence parts={p.parts} gap={gap} />
      </div>
      {isFeedKind(draft.kind) ? (
        <>
          <fieldset>
            <legend className="mb-1.5 text-xs font-medium text-muted">{SLOTS.asset}</legend>
            <FeedPicker
              feeds={p.feeds}
              picked={draft.feedHex}
              onPick={(hex) => setDraft((d) => ({ ...d, feedHex: hex, target: "" }))}
            />
            <p className="mt-1.5 text-xs text-muted">{SLOTS.assetHelp}</p>
            <IssueList issues={at("feed")} className="mt-1.5" />
          </fieldset>
          <DirectionSlot value={draft.direction} onChange={setDirection} />
        </>
      ) : (
        <div className="space-y-1.5">
          {draft.kind === "average" ? <PoolSearch onPick={setAccount} /> : null}
          <AccountSlot
            kind={draft.kind}
            value={draft.account}
            read={p.slotRead}
            names={p.names}
            onChange={setAccount}
            onCheckAgain={p.onCheckAgain}
          />
          {/* Sprint 43: the token the accepted account names, as soon as its mint is read (answer 5). */}
          {p.token ? <TokenLabel token={p.token} className="text-sm" /> : null}
          {/* When the slot already says why the reader refused the account, it is not said twice. */}
          <IssueList issues={slotSaysWhy ? [] : at("account")} />
        </div>
      )}
      {draft.kind === "average" ? <DirectionSlot value={draft.direction} onChange={setDirection} /> : null}
      {draft.kind === "curve" ? (
        <CurveTarget read={p.slotRead} issues={at("target")} />
      ) : (
        <div className="space-y-1.5">
          <label htmlFor={`${id}-target`} className="text-xs font-medium text-muted">
            {unit ? POOL_SLOT.target(unit.quote) : SLOTS.target[draft.kind]}
          </label>
          <div className={isFeedKind(draft.kind) ? "op-num pre" : "op-num"}>
            {isFeedKind(draft.kind) ? (
              <span className="op-pre" aria-hidden="true">
                $
              </span>
            ) : null}
            <input
              id={`${id}-target`}
              data-op-next="target"
              inputMode="decimal"
              autoComplete="off"
              value={draft.target}
              onChange={(e) => setDraft((d) => ({ ...d, target: e.target.value }))}
              aria-describedby={`${id}-target-help`}
              aria-invalid={at("target").some((i) => i.level === "refuse")}
              className="input"
            />
          </div>
          {draft.kind === "close" && p.priceNowInput ? (
            <UpOrDown price={p.priceNowInput} onPick={(target) => setDraft((d) => ({ ...d, target }))} />
          ) : null}
          {p.pool?.read ? <PoolFacts pool={p.pool.read} distanceBps={p.pool.distanceBps} below={below} /> : null}
          <p id={`${id}-target-help`} className="text-xs text-muted">
            {p.valueNow && draft.kind !== "average" ? `${SLOTS.now(p.valueNow, below)} ` : ""}
            {SLOTS.targetHelp[draft.kind]}
            {draft.kind === "average" ? ` ${POOL_SLOT.window}` : ""}
          </p>
          <IssueList issues={at("target")} />
        </div>
      )}
      {t.epoch ? (
        <div className="space-y-1.5">
          <label htmlFor={`${id}-epoch`} className="text-xs font-medium text-muted">
            {SLOTS.epoch}
          </label>
          <input
            id={`${id}-epoch`}
            inputMode="numeric"
            value={draft.epoch}
            onChange={(e) => setDraft((d) => ({ ...d, epoch: e.target.value.trim() }))}
            className="min-h-11 w-full rounded-sm border border-field-line bg-bg px-3 py-2.5 text-base text-text tabular-nums"
          />
          <p className="text-xs text-muted">{SLOTS.epochHelp(p.epochNow?.toString() ?? "…")}</p>
          <IssueList issues={at("epoch")} />
        </div>
      ) : null}
      <DeadlineSlot
        deadline={draft.deadline}
        chainNow={p.chainNow}
        entriesClose={p.entriesClose}
        issues={at("deadline")}
        onChange={(deadline) => setDraft((d) => ({ ...d, deadline }))}
      />
    </Card>
  );
}

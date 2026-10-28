/**
 * Purpose: the three tier cards of the creation box's Cost section (V5-PROGRAM-SPEC 1.0.5 §5.1; Sprint 34): Loaf,
 *          Batch and Bakery, each priced and split by the config's own tier table (its price in US$, the part that
 *          becomes the pot's prize, the creator's share of the entries), in place of the amount picker. A card sets the
 *          draft's amount to its tier's exact price (an opening pays its tier's price, never another amount). For a
 *          wallet on the Levain list, each card says the credits left of its tier, and "Open with a Levain credit"
 *          appears when the chosen tier has one.
 * Version: 0.1.0
 * Sprint:  34 (the site for v5)
 */
"use client";

import { useId } from "react";
import type { GlobalConfig, OpeningCredits } from "@brot/sdk/read";

import { cx } from "@/components/ui/cx";
import type { Issue } from "./check";
import { creditsOf } from "./check-v5";
import { CREDIT, TIERS } from "./copy-v5";
import { tierOfUsd, type Draft } from "./draft";
import { IssueList } from "./issue-list";

export function TierCards(props: {
  draft: Draft;
  setDraft: (change: (d: Draft) => Draft) => void;
  config: GlobalConfig | null;
  credits: OpeningCredits | null;
  now: bigint | null;
  issues: Issue[];
}) {
  const id = useId();
  const tiers = props.config ? props.config.tiers.tiers.slice(0, props.config.tiers.count) : [];
  const prices = tiers.map((t) => t.priceUsd);
  const chosen = tierOfUsd(props.draft.usd, prices);
  const left = (slot: number) => (props.now === null ? 0 : creditsOf(props.credits, slot + 1, props.now));
  const canCredit = chosen !== null && left(chosen - 1) > 0;
  return (
    <fieldset data-testid="tier-cards">
      <legend className="mb-1.5 text-xs font-medium text-muted">{TIERS.legend}</legend>
      <div className="grid grid-cols-1 gap-2 min-[520px]:grid-cols-3">
        {tiers.map((t, slot) => {
          const on = chosen === slot + 1;
          const credits = left(slot);
          return (
            <label
              key={slot}
              data-tier={TIERS.names[slot]}
              className={cx(
                "block cursor-pointer rounded-sm border p-3 text-sm",
                on ? "border-accent bg-[var(--spot)]" : "border-line",
              )}
            >
              <input
                type="radio"
                name={`${id}-tier`}
                className="sr-only"
                checked={on}
                onChange={() => props.setDraft((d) => ({ ...d, usd: t.priceUsd.toString(), credit: d.credit && credits > 0 }))}
              />
              <b className="block font-display text-lg">{TIERS.names[slot] ?? `Tier ${slot + 1}`}</b>
              <span className="block tabular-nums">{TIERS.price(t.priceUsd)}</span>
              <small className="block text-xs text-muted">{TIERS.prize(t.prizeBps)}</small>
              <small className="block text-xs text-muted">{TIERS.share(t.creatorShareBps)}</small>
              {credits > 0 ? <small className="mt-1 block text-xs font-medium">{TIERS.credits(credits)}</small> : null}
            </label>
          );
        })}
      </div>
      {canCredit ? (
        <label className="mt-2 flex items-start gap-2 text-sm" data-testid="credit-toggle">
          <input
            type="checkbox"
            checked={props.draft.credit}
            onChange={(e) => props.setDraft((d) => ({ ...d, credit: e.target.checked }))}
          />
          <span>
            <b>{CREDIT.toggle}</b>
            <small className="block text-xs text-muted">
              {CREDIT.lead} {CREDIT.burned}
            </small>
          </span>
        </label>
      ) : null}
      <IssueList issues={props.issues} className="mt-1.5" />
    </fieldset>
  );
}

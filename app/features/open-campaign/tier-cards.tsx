/**
 * Purpose: the three tier cards of the creation box's Cost section (V5-PROGRAM-SPEC 1.0.5 §5.1; Sprint 34): Loaf,
 *          Batch and Bakery, each priced and split by the config's own tier table (its price in US$, the part that
 *          becomes the pot's prize, the creator's share of the entries), in place of the amount picker. A card sets the
 *          draft's amount to its tier's exact price (an opening pays its tier's price, never another amount). For a
 *          wallet on the Levain list, each card says the credits left of its tier, and "Use a Levain credit" appears
 *          when the chosen tier has one, its terms in its "i". Since the founder's redesign (2026-11-12) each card
 *          carries its tier's pixel art (public/img/pixel, from the founder's mock-up) and a link to compare the tiers.
 * Version: 0.2.0 (the redesign's cards; 0.1.0, Sprint 34)
 * Sprint:  34 (the site for v5); outside the roadmap, 2026-11-12
 */
"use client";

import { useId } from "react";
import Link from "next/link";
import type { GlobalConfig, OpeningCredits } from "@brot/sdk/read";

import { cx } from "@/components/ui/cx";
import { InfoTip } from "@/components/ui/info-tip";
import { pct } from "../entry/copy";
import type { Issue } from "./check";
import { creditsOf } from "./check-v5";
import { SHORT } from "./copy-short";
import { CREDIT, TIERS } from "./copy-v5";
import { tierOfUsd, type Draft } from "./draft";
import { IssueList } from "./issue-list";

const ART = ["loaf", "batch", "bakery"];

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
      <legend className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted">
        {SHORT.tier}
        <Link href="/fees" className="op2-q" title={SHORT.compare} aria-label={SHORT.compare}>
          ?
        </Link>
      </legend>
      <div className="op2-tiers">
        {tiers.map((t, slot) => {
          const on = chosen === slot + 1;
          const credits = left(slot);
          const name = TIERS.names[slot] ?? `Tier ${slot + 1}`;
          return (
            <label key={slot} data-tier={TIERS.names[slot]} className={cx("op2-tier", on && "on")}>
              <input
                type="radio"
                name={`${id}-tier`}
                className="sr-only"
                checked={on}
                onChange={() =>
                  props.setDraft((d) => ({ ...d, usd: t.priceUsd.toString(), credit: d.credit && credits > 0 }))
                }
              />
              <span className={cx("op2-tier-art", ART[slot])} aria-hidden="true" />
              <span className="op2-tier-h">
                <b className="op2-tier-name">{name}</b>
                <span className="tabular-nums">{TIERS.price(t.priceUsd)}</span>
              </span>
              <span className="op2-tier-line" title={TIERS.prize(t.prizeBps)}>
                <span className="op2-ic sack" aria-hidden="true" />
                <span>
                  <b>{pct(t.prizeBps)}</b> {SHORT.toPot}
                </span>
              </span>
              <span className="op2-tier-line" title={TIERS.share(t.creatorShareBps)}>
                <span className="op2-ic reward" aria-hidden="true" />
                <span>
                  <b>{pct(t.creatorShareBps)}</b> {SHORT.toYou}
                </span>
              </span>
              <small className="op2-tier-credits">{credits > 0 ? TIERS.credits(credits) : " "}</small>
            </label>
          );
        })}
      </div>
      {canCredit ? (
        <div className="mt-2 flex items-center gap-2 text-sm font-semibold" data-testid="credit-toggle">
          <label className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={props.draft.credit}
              onChange={(e) => props.setDraft((d) => ({ ...d, credit: e.target.checked }))}
              className="size-4 accent-[var(--accent)]"
            />
            {SHORT.credit}
          </label>
          <InfoTip label={SHORT.about(CREDIT.toggle)}>
            {CREDIT.lead} {CREDIT.burned}
          </InfoTip>
        </div>
      ) : null}
      <IssueList issues={props.issues} className="mt-1.5" />
    </fieldset>
  );
}

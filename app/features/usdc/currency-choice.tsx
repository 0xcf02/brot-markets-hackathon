/**
 * Purpose: the creation box's choice of the pot's currency (Sprint 37b): SOL or USDC, shown only while the USDC switch
 *          is on, so with it off the box opens in SOL as before and no USDC word is on screen. Since 2026-11-11 a
 *          Levain credit opening offers it too (the program takes either; the founders' decision 3 of the USDC devnet
 *          work): free, so test USDC is needed only to enter.
 *          Since the founder's redesign of /open (2026-11-12) a two-way switch, its note in an "i", each side with its
 *          coin's logo (features/tokens/feed-icons.ts).
 * Version: 0.2.1 (the coins' logos; 0.2.0, the redesign; 0.1.0, a credit in USDC; 0.0.1, Sprint 37b)
 * Sprint:  37b (the site in USDC, switched off); USDC on devnet; outside the roadmap, 2026-11-12
 */
"use client";

import type { GlobalConfig } from "@brot/sdk/read";

import { InfoTip } from "@/components/ui/info-tip";
import { SHORT } from "@/features/open-campaign/copy-short";
import type { Draft } from "@/features/open-campaign/draft";
import { TokenIcon } from "@/features/tokens/token-icon";
import { CURRENCY } from "./copy-usdc";
import { usdcOn } from "./switches";

/** The currencies the box offers: SOL alone while the USDC switch is off. */
export const currencyOptions = (config: GlobalConfig | null | undefined): readonly Draft["currency"][] =>
  usdcOn(config) ? ["sol", "usdc"] : ["sol"];

export function CurrencyChoice({
  draft,
  setDraft,
  config,
}: {
  draft: Draft;
  setDraft: (change: (d: Draft) => Draft) => void;
  config: GlobalConfig | null;
}) {
  const options = currencyOptions(config);
  if (options.length < 2) return null;
  const note =
    draft.currency === "usdc" ? (draft.credit ? CURRENCY.usdcCreditNote : CURRENCY.usdcNote) : CURRENCY.solNote;
  // The opening box's redesign (2026-11-12): a two-way switch, "Pot in SOL | USDC", its note in the "i".
  return (
    <fieldset className="flex flex-wrap items-center gap-2 text-sm" data-testid="currency-choice">
      <legend className="sr-only">{CURRENCY.legend}</legend>
      <span aria-hidden="true" className="text-xs text-muted">
        {SHORT.potIn}
      </span>
      <div className="op2-seg">
        {options.map((c) => (
          <label key={c} className={draft.currency === c ? "on" : undefined}>
            <input
              type="radio"
              name="currency"
              value={c}
              className="sr-only"
              checked={draft.currency === c}
              onChange={() => setDraft((d) => ({ ...d, currency: c }))}
            />
            <TokenIcon feed mint="" ticker={c === "usdc" ? "USDC" : "SOL"} />
            {c === "usdc" ? CURRENCY.usdc : CURRENCY.sol}
          </label>
        ))}
      </div>
      <InfoTip label={SHORT.about(CURRENCY.legend.toLowerCase())}>{note}</InfoTip>
    </fieldset>
  );
}

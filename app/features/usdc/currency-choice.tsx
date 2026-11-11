/**
 * Purpose: the creation box's choice of the pot's currency (Sprint 37b): SOL or USDC, shown only while the USDC switch
 *          is on, so with it off the box opens in SOL as before and no USDC word is on screen. Since 2026-11-11 a
 *          Levain credit opening offers it too (the program takes either; the founders' decision 3 of the USDC devnet
 *          work): free, so test USDC is needed only to enter.
 * Version: 0.1.0 (a credit in USDC; 0.0.1, Sprint 37b)
 * Sprint:  37b (the site in USDC, switched off); USDC on devnet
 */
"use client";

import type { GlobalConfig } from "@brot/sdk/read";

import type { Draft } from "@/features/open-campaign/draft";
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
  const note = draft.currency === "usdc" ? (draft.credit ? CURRENCY.usdcCreditNote : CURRENCY.usdcNote) : CURRENCY.solNote;
  return (
    <fieldset className="space-y-1 text-sm" data-testid="currency-choice">
      <legend className="text-xs font-semibold text-muted">{CURRENCY.legend}</legend>
      <div className="flex gap-3">
        {options.map((c) => (
          <label key={c} className="flex items-center gap-1.5">
            <input
              type="radio"
              name="currency"
              value={c}
              checked={draft.currency === c}
              onChange={() => setDraft((d) => ({ ...d, currency: c }))}
            />
            {c === "usdc" ? CURRENCY.usdc : CURRENCY.sol}
          </label>
        ))}
      </div>
      <p className="m-0 text-xs text-muted">{note}</p>
    </fieldset>
  );
}

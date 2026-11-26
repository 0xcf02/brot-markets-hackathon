/**
 * Purpose: the creation box's choice of the pot's money (Sprint 51; QUESTION-FORMATS-SPEC 1.0.6 section 7.1): SOL, or USDC while
 *          the config's USDC switch is on (../usdc/switches.ts), with the USDC feature's own words (../usdc/copy-usdc.ts): what each
 *          choice means for entries, the prize, the tier's price and the rents. Nothing is drawn while the switch is off, and the
 *          draft's currency is then SOL whatever it holds (`openCurrency`). The tier stays the first (a wallet's opening is Loaf).
 * Version: 0.1.0
 * Sprint:  51 (lane qw)
 */
"use client";

import type { GlobalConfig } from "@brot/sdk/read";

import { CURRENCY } from "../usdc/copy-usdc";
import { currencyChoices, type PotDraft } from "./question";

export function PotMoney(props: {
  config: GlobalConfig | null | undefined;
  draft: PotDraft;
  set: (d: PotDraft) => void;
}) {
  const choices = currencyChoices(props.config);
  if (choices.length === 0) return null;
  const { draft, set } = props;
  return (
    <fieldset className="grid gap-1 text-sm" data-testid="pot-open-money">
      <legend className="text-xs text-muted">{CURRENCY.legend}</legend>
      <div className="flex flex-wrap gap-3">
        {choices.map((c) => (
          <label key={c} className="flex cursor-pointer items-center gap-1.5">
            <input
              type="radio"
              name="pot-currency"
              checked={draft.currency === c}
              onChange={() => set({ ...draft, currency: c })}
            />
            {c === "usdc" ? CURRENCY.usdc : CURRENCY.sol}
          </label>
        ))}
      </div>
      <p className="text-muted">{draft.currency === "usdc" ? CURRENCY.usdcNote : CURRENCY.solNote}</p>
    </fieldset>
  );
}

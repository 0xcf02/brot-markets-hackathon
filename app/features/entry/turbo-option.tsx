/**
 * Purpose: the Turbo option of the entry panel (Sprint 34): a checkbox, shown only when the campaign takes Turbo, with
 *          the surcharge at the campaign's rate and the live estimate (turbo.ts) in a polite live region, and the
 *          plain notice that the estimate does not apply the viability rule. Nothing here signs: the review prepares
 *          the join with `prepareJoin({ turbo })`, whose exact surcharge is the bound the wallet signs.
 * Version: 0.1.0
 * Sprint:  34 (the site for v5)
 */
"use client";

import type { Campaign } from "@brot/sdk/read";

import { sol4 } from "./amount";
import { TURBO } from "./copy-turbo";
import type { EntrySide } from "./estimate";
import { turboView } from "./turbo";

export function TurboOption(props: {
  campaign: Campaign;
  side: EntrySide;
  amount: bigint | null;
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  const c = props.campaign;
  const view = props.amount !== null && props.amount > 0n ? turboView(c, props.side, props.amount) : null;
  return (
    <div className="space-y-1 text-[13px]" data-testid="turbo-option">
      <label className="flex items-center gap-2 font-medium">
        <input type="checkbox" checked={props.on} onChange={(e) => props.onChange(e.target.checked)} />
        {TURBO.option}
      </label>
      <p className="m-0 text-xs text-muted">{TURBO.what(c.turboSurchargeBps, c.turboFeeBps)}</p>
      {props.on && view ? (
        <div aria-live="polite" className="text-xs">
          <p className="m-0 tabular-nums">{TURBO.surcharge(sol4(view.turbo, "up"))}</p>
          <p className="m-0 tabular-nums">
            {TURBO.ifWins(sol4(view.ifWins))}; {TURBO.ifLoses(sol4(view.ifLoses))}.
          </p>
          <p className="m-0 text-muted" data-notice="turbo-estimate">
            {TURBO.estimate}
          </p>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Purpose: the creation box's one button and its total (spec 3.12), at the foot of the preview and in the phone's
 *          sticky bar: "Connect" while no wallet is connected; the first thing that still stops the
 *          opening, as a disabled button, with the others listed under it; or "Review and sign", only for a verdict of
 *          the draft on screen. Nothing here signs: the review and the signature are use-open-flow.ts's, behind the
 *          SDK's preparation (A-3). The total is "–" until the opening is priced. With a Levain credit (2026-11-05)
 *          the same place and bar stay, and the button leads to the credit's own button in Cost.
 * Version: 0.2.2 (the redesign: no "finish the items" line under a disabled button; 0.2.1, the credit opening keeps
 *          the button and its reasons on screen; 0.2.0, the Sprint 19 reviews)
 * Sprint:  19 (site: open a campaign); outside the roadmap, 2026-11-05
 */
"use client";

import { Info } from "lucide-react";

import { Button } from "@/components/ui/button";
import { PANEL } from "../entry/copy";
import { readyToReview, type BoxCheck } from "./check";
import { ACTION, MONEY } from "./copy-money";
import { CREDIT } from "./copy-v5";
import type { Draft } from "./draft";
import { exactSol } from "./quote";
import { usdcText } from "../usdc/money";

export function OpenAction(p: {
  check: BoxCheck | null;
  /** The draft on screen: the button acts only on a verdict computed for it. */
  draft: Draft;
  connected: boolean;
  wallet: { installed: boolean; connecting: boolean; connectInstalled: () => void };
  preparing: boolean;
  onReview: () => void;
  /** The phone's bar: one line, no list of reasons. */
  bar?: boolean;
  /** A Levain credit's opening: the button leads to the credit's own button in Cost (`onReview` scrolls there). */
  credit?: boolean;
}) {
  const issues = (p.check?.issues ?? []).filter((i) => i.place !== "wallet");
  const ok = p.check !== null && readyToReview(p.check, p.draft);
  const total = p.check?.total;
  const units = p.check?.units ? ` + ${usdcText(p.check.units)} USDC` : "";
  const label = ok ? (p.credit ? CREDIT.go : ACTION.review) : (p.check?.issues[0]?.tag ?? ACTION.review);
  const button = !p.connected ? (
    <Button wide={!p.bar} disabled={!p.wallet.installed || p.wallet.connecting} onClick={p.wallet.connectInstalled}>
      {p.wallet.connecting ? PANEL.connecting : p.wallet.installed ? PANEL.connect : PANEL.noWallet}
    </Button>
  ) : (
    <Button wide={!p.bar} disabled={!ok || p.preparing} onClick={p.onReview}>
      {p.preparing ? ACTION.preparing : label}
    </Button>
  );
  if (p.bar) {
    return (
      <div className="fixed inset-x-0 bottom-0 z-30 flex items-center gap-3 border-t border-line bg-panel px-4 py-3 min-[861px]:hidden">
        <p className="min-w-0 flex-1">
          <small className="block text-[11px] text-muted">{MONEY.total}</small>
          <b className="font-display text-xl tabular-nums">
            {total !== null && total !== undefined ? `≈ ${exactSol(total)} SOL${units}` : "–"}
          </b>
        </p>
        {button}
      </div>
    );
  }
  return (
    <div className="space-y-2 border-t border-line p-4">
      <p className="flex items-baseline justify-between text-sm">
        <span>{MONEY.total}</span>
        <b className="font-display text-2xl tabular-nums" data-testid="box-total">
          {total !== null && total !== undefined ? `≈ ${exactSol(total)} SOL${units}` : "–"}
        </b>
      </p>
      {p.connected && issues.length > 1 ? (
        <p className="flex gap-1.5 text-xs text-muted">
          <Info className="mt-px size-3.5 shrink-0" aria-hidden="true" />
          <span>
            {ACTION.also(
              issues
                .slice(1)
                .map((i) => i.tag)
                .join(" · "),
            )}
          </span>
        </p>
      ) : null}
      {/* On a phone the sticky bar carries the button: one button on screen at a time. */}
      <div className="max-[860px]:hidden">{button}</div>
      {/* The founder's redesign (2026-11-12): the disabled button already says what is missing. */}
      {ok ? <p className="text-xs text-muted">{ACTION.ready}</p> : null}
    </div>
  );
}

/**
 * Purpose: the creator's "Cancel this campaign" before the first entry (V5-PROGRAM-SPEC 1.0.5 §5.10; Sprint 34): shown
 *          only to the stored creator of a campaign that is not the house's, with what a cancel does (the prize back,
 *          the opening fee kept, a credit burned, the sponsors' pot parts back), and, while it is allowed, the act
 *          sheet: the SDK's `buildCreatorCancelCampaign`, its summary read from the bytes and its simulation (A-3).
 *          Once a baker joined, it says why the cancel is past instead of offering it.
 * Version: 0.2.0 (Sprint 47: on kind 19, the line that resolving returns the opening fee and cancelling does not, when
 *          its Cake already shows a house-failure void, features/cake/cancel.ts)
 * Sprint:  34 (the site for v5); 47
 */
"use client";

import { tx } from "@/lib/brot";
import { InfoTip } from "@/components/ui/info-tip";
import { cancelKeepsReturnedFee } from "@/features/cake/cancel";
import { CAKE_COPY } from "@/features/cake/copy";
import { cakeOf } from "@/features/cake/view";
import { ActSheet } from "@/features/act/act-sheet";
import { prepareSiteAct } from "@/features/act/site-act";
import { BUILT_FOR } from "@/lib/deploy";
import { rpc } from "@/lib/rpc";
import { cancelProblem, cancelStateOf } from "./cancel";
import { CANCEL } from "./copy-v5";
import type { PageData } from "./load";

export function CancelPanel({ data, wallet, onSent }: { data: PageData; wallet: string | null; onSent: () => void }) {
  const state = cancelStateOf(data.campaign, wallet);
  if (!state.show || (!state.allowed && state.why === "closed")) return null;
  const sponsors = state.allowed ? CANCEL.sponsors(state.sponsors) : null;
  return (
    <section aria-labelledby="cancel-title" className="panel" data-testid="cancel-panel">
      <h2 id="cancel-title" className="panel-head">
        {CANCEL.title}
      </h2>
      {state.allowed ? (
        <div className="space-y-2 text-sm">
          <p className="m-0">{CANCEL.lead}</p>
          <p className="m-0 text-xs text-muted">{CANCEL.what(state.credit)}</p>
          {cancelKeepsReturnedFee(data.campaign, cakeOf(data.campaign, data.metric), data.chain) ? (
            <p role="note" className="m-0 text-sm font-semibold" data-testid="cake-cancel-fee">
              {CAKE_COPY.cancelKeepsFee} <InfoTip label={CAKE_COPY.cancelTipLabel}>{CAKE_COPY.cancelKeepsFeeTip}</InfoTip>
            </p>
          ) : null}
          {sponsors ? <p className="m-0 text-xs text-muted">{sponsors}</p> : null}
          <ActSheet
            label={CANCEL.button}
            tone="secondary"
            onSent={onSent}
            prepare={async (signer) => {
              const refused = cancelProblem(data.campaign, signer, CANCEL);
              if (refused) return refused;
              return prepareSiteAct({
                rpc,
                wallet: signer,
                deploySlot: BUILT_FOR,
                build: (canceller) => tx.buildCreatorCancelCampaign({ canceller, campaign: data.address }),
                campaign: { address: data.address, account: data.campaign },
              });
            }}
          />
        </div>
      ) : (
        <p className="m-0 text-sm text-muted">{state.why === "entries" ? CANCEL.entries : CANCEL.closed}</p>
      )}
    </section>
  );
}

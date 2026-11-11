/**
 * Purpose: a campaign's own switches, for any signed-in partner, by its state: a draft gets "Iniciar campanha", which
 *          asks once more before it calls `start` (the ramp starts today); a running one, pause (a reason is required,
 *          so the next partner knows why) and today's cap; a paused one, resume and today's cap (0 to 5,000, only
 *          lowering the ramp's, until midnight in Brasília). A stopped campaign has none: the caller never draws this.
 *          Each goes through the panel's route to Vitrine (brot_panel_campaign), which records who did it.
 * Version: 0.1.0 (2026-11-07)
 * Sprint:  Vitrine by campaign (2026-11-07)
 */
"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { CAMPAIGN } from "./copy-campaign";
import type { CampaignStatus } from "./schemas-campaign";
import { useVitrineWrite } from "./use-write";

const FIELD = "min-h-9 rounded-sm border border-field-line bg-transparent px-2.5 text-[13px]";
export const MAX_CAMPAIGN_CAP = 5000;

type Props = { id: number; name: string; status: Exclude<CampaignStatus, "stopped">; cap: number; masterOff: boolean };

export function CampaignControls({ id, name, status, cap, masterOff }: Props) {
  const { state, send } = useVitrineWrite();
  const [confirming, setConfirming] = useState(false);
  const [reason, setReason] = useState("");
  const [newCap, setNewCap] = useState(String(cap));
  const busy = state.step === "busy";
  const path = `/campaigns/${id}/action` as const;
  const capNumber = Number(newCap);
  const capOk = /^\d{1,4}$/.test(newCap) && capNumber <= MAX_CAMPAIGN_CAP;

  return (
    <div className="space-y-3 border-t border-line pt-4" data-testid="vitrine-campaign-controls">
      {masterOff ? <Notice tone="warn">{CAMPAIGN.masterOff}</Notice> : null}
      {status === "draft" ? (
        confirming ? (
          <div className="space-y-2" data-testid="campaign-start-confirm">
            <p className="m-0 text-sm">{CAMPAIGN.confirm(name)}</p>
            <div className="flex flex-wrap gap-2">
              <Button
                disabled={busy}
                onClick={() => void send(path, { action: "start" }).then((ok) => ok && setConfirming(false))}
              >
                {CAMPAIGN.confirmYes}
              </Button>
              <Button variant="secondary" disabled={busy} onClick={() => setConfirming(false)}>
                {CAMPAIGN.cancel}
              </Button>
            </div>
          </div>
        ) : (
          <Button onClick={() => setConfirming(true)}>{CAMPAIGN.start}</Button>
        )
      ) : null}
      {status === "paused" ? (
        <Button disabled={busy} onClick={() => send(path, { action: "resume" })}>
          {CAMPAIGN.resume}
        </Button>
      ) : null}
      {status === "running" ? (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (reason.trim())
              void send(path, { action: "pause", reason: reason.trim() }).then((ok) => ok && setReason(""));
          }}
        >
          <label className="sr-only" htmlFor="campaign-pause-reason">
            {CAMPAIGN.pauseReason}
          </label>
          <input
            id="campaign-pause-reason"
            className={`${FIELD} min-w-0 flex-1`}
            placeholder={CAMPAIGN.pauseReason}
            maxLength={200}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <Button variant="secondary" type="submit" disabled={busy || !reason.trim()}>
            {CAMPAIGN.pause}
          </Button>
        </form>
      ) : null}
      {status !== "draft" ? (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (capOk) void send(path, { action: "cap", cap: capNumber });
          }}
        >
          <label className="text-xs text-muted" htmlFor="campaign-cap">
            {CAMPAIGN.cap}
          </label>
          <input
            id="campaign-cap"
            className={`${FIELD} w-24`}
            inputMode="numeric"
            value={newCap}
            onChange={(e) => setNewCap(e.target.value.trim())}
            aria-invalid={!capOk}
            aria-describedby="campaign-cap-note"
          />
          <Button variant="secondary" type="submit" disabled={busy || !capOk || capNumber === cap}>
            {CAMPAIGN.capSet}
          </Button>
          <span id="campaign-cap-note" className="basis-full text-[11px] text-dim">
            {CAMPAIGN.capNote}
          </span>
        </form>
      ) : null}
      {state.step === "failed" ? <Notice tone="danger">{state.message}</Notice> : null}
    </div>
  );
}

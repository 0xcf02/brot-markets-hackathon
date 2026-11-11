/**
 * Purpose: the oven's switches, for any signed-in partner: pause (a reason is required, so the next partner knows
 *          why), resume, and today's cap (0 to 3,000; it lasts until midnight in Brasília, then the ramp's plan takes
 *          over again). Each goes through the panel's route to Vitrine, which records who did it (panel_actions).
 *          Since 0.2.0 they are labelled as the master switch, which holds every campaign (each campaign has its own,
 *          campaign-controls.tsx).
 * Version: 0.2.0 (2026-11-07: the master switch's label; 0.1.0, Vitrine)
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02); Vitrine by campaign (2026-11-07)
 */
"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { CAMPAIGN } from "./copy-campaign";
import { useVitrineWrite } from "./use-write";

const FIELD = "min-h-9 rounded-sm border border-field-line bg-transparent px-2.5 text-[13px]";

export function OvenControls({ paused, cap }: { paused: boolean; cap: number }) {
  const { state, send } = useVitrineWrite();
  const [reason, setReason] = useState("");
  const [newCap, setNewCap] = useState(String(cap));
  const busy = state.step === "busy";
  const capNumber = Number(newCap);
  const capOk = /^\d{1,4}$/.test(newCap) && capNumber <= 3000;

  return (
    <div className="space-y-3 border-t border-line pt-4" data-testid="vitrine-oven-controls">
      <div>
        <p className="m-0 text-xs font-semibold" data-testid="vitrine-master-label">
          {CAMPAIGN.master}
        </p>
        <p className="m-0 text-[11px] text-dim">{CAMPAIGN.masterNote}</p>
      </div>
      {paused ? (
        <Button disabled={busy} onClick={() => send("/oven", { action: "resume" })}>
          Resume sending
        </Button>
      ) : (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (reason.trim())
              void send("/oven", { action: "pause", reason: reason.trim() }).then((ok) => ok && setReason(""));
          }}
        >
          <label className="sr-only" htmlFor="vitrine-pause-reason">
            Why pause
          </label>
          <input
            id="vitrine-pause-reason"
            className={`${FIELD} min-w-0 flex-1`}
            placeholder="Why pause? (required)"
            maxLength={200}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <Button variant="secondary" type="submit" disabled={busy || !reason.trim()}>
            Pause
          </Button>
        </form>
      )}
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (capOk) void send("/oven", { action: "cap", cap: capNumber });
        }}
      >
        <label className="text-xs text-muted" htmlFor="vitrine-cap">
          Today&apos;s cap
        </label>
        <input
          id="vitrine-cap"
          className={`${FIELD} w-24`}
          inputMode="numeric"
          value={newCap}
          onChange={(e) => setNewCap(e.target.value.trim())}
          aria-invalid={!capOk}
        />
        <Button variant="secondary" type="submit" disabled={busy || !capOk || capNumber === cap}>
          Set for today
        </Button>
      </form>
      {state.step === "failed" ? <Notice tone="danger">{state.message}</Notice> : null}
    </div>
  );
}

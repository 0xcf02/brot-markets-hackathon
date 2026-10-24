/**
 * Purpose: the Overview's lockdown switch: "Lock the server" or "Unlock the server" (both while the bot has not read
 *          Discord yet), then a confirm step that says what will happen before anything is sent; the same as
 *          `/lockdown on|off` on Discord, recorded in the bot's history under the signed-in wallet's role.
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
"use client";

import { useState } from "react";
import { Lock, LockOpen } from "lucide-react";

import { Button } from "@/components/ui/button";
import { DISCORD } from "./copy";
import { WriteResult } from "./form-bits";
import { useBotWrite } from "./use-bot-write";

const ASK = {
  on: "Lock the server now? The bot does what /lockdown on does on Discord, until someone unlocks it.",
  off: "Unlock the server now? The bot does what /lockdown off does on Discord.",
};

export function LockdownButton({ lockdown }: { lockdown: boolean | null }) {
  const [asking, setAsking] = useState<boolean | null>(null);
  const { state, send, reset } = useBotWrite();
  const busy = state.step === "busy";

  async function confirm() {
    if (asking === null) return;
    if (await send("POST", "/lockdown", { on: asking })) setAsking(null);
  }

  if (asking !== null)
    return (
      <div className="space-y-3" data-testid="lockdown-confirm">
        <p className="m-0 text-sm text-text">{asking ? ASK.on : ASK.off}</p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={confirm} disabled={busy}>
            {busy ? DISCORD.saving : asking ? "Yes, lock it" : "Yes, unlock it"}
          </Button>
          <Button variant="secondary" onClick={() => (setAsking(null), reset())} disabled={busy}>
            {DISCORD.cancel}
          </Button>
        </div>
        <WriteResult state={state} />
      </div>
    );
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {lockdown !== true ? (
          <Button variant="secondary" onClick={() => (reset(), setAsking(true))}>
            <Lock className="size-3.5" aria-hidden="true" />
            Lock the server
          </Button>
        ) : null}
        {lockdown !== false ? (
          <Button variant="secondary" onClick={() => (reset(), setAsking(false))}>
            <LockOpen className="size-3.5" aria-hidden="true" />
            Unlock the server
          </Button>
        ) : null}
      </div>
      <WriteResult state={state} done="Done. The state above is what the bot now reports." />
    </div>
  );
}

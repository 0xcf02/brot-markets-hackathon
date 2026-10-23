/**
 * Purpose: "New tracked link" on the Invites page: a label (1 to 60 characters) and, optionally, the member it belongs
 *          to (member-picker.tsx); the bot makes a never-expiring unique invite, as `/invite` does, and the new link is
 *          shown to copy. The bot refuses (409) while invite tracking is off, and says so.
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
"use client";

import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, TextInput } from "@/components/ui/field";
import { CopyButton } from "@/features/campaign-page/copy-button";
import { WriteResult } from "./form-bits";
import { MemberPicker, type Picked } from "./member-picker";
import { useBotWrite } from "./use-bot-write";

export function InviteForm() {
  const [label, setLabel] = useState("");
  const [owner, setOwner] = useState<Picked>(null);
  const { state, send } = useBotWrite();
  const clean = label.trim();
  const ok = clean.length >= 1 && clean.length <= 60;
  const made = state.step === "done" ? (state.data as { link?: { url?: string } }).link?.url : undefined;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!ok) return;
    if (await send("POST", "/invites", { label: clean, ...(owner ? { ownerId: owner.id } : {}) })) {
      setLabel("");
      setOwner(null);
    }
  }

  return (
    <Card as="section" aria-labelledby="invite-new" className="min-w-0 p-4">
      <h2 id="invite-new" className="panel-head">
        New tracked link
        <span className="hint">never expires</span>
      </h2>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <div className="grid grid-cols-1 gap-4 min-[760px]:grid-cols-2">
          <Field
            label="Label"
            help="Who or where the link is for, as the scoreboard will show it. Up to 60 characters."
          >
            {({ id, describedBy }) => (
              <TextInput
                id={id}
                aria-describedby={describedBy}
                value={label}
                maxLength={60}
                onChange={(e) => setLabel(e.target.value)}
              />
            )}
          </Field>
          <MemberPicker
            label="Owner (optional)"
            help="The member whose link this is."
            value={owner}
            onChange={setOwner}
          />
        </div>
        <Button type="submit" disabled={!ok || state.step === "busy"}>
          {state.step === "busy" ? "Creating…" : "Create the link"}
        </Button>
        <WriteResult state={state} done="Link created." />
        {made ? (
          <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
            <code className="min-w-0 truncate">{made}</code>
            <CopyButton text={made} label="the new invite link" compact />
          </div>
        ) : null}
      </form>
    </Card>
  );
}

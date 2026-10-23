/**
 * Purpose: "Award points" on the Points page: a member (member-picker.tsx), a change from -1000 to 1000 that is not 0
 *          (a negative one takes points back), and a reason of 3 to 120 characters; the bot records it in the member's
 *          history and in its own, and the member's new total is shown.
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
"use client";

import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, TextInput } from "@/components/ui/field";
import { WriteResult } from "./form-bits";
import { MemberPicker, type Picked } from "./member-picker";
import { useBotWrite } from "./use-bot-write";

const deltaProblem = (raw: string): string | null => {
  if (!/^-?\d+$/.test(raw.trim())) return "Write a whole number, negative to take points back.";
  const n = Number(raw);
  if (n === 0) return "The change cannot be 0.";
  return n < -1000 || n > 1000 ? "Between -1000 and 1000." : null;
};

export function AwardForm() {
  const [who, setWho] = useState<Picked>(null);
  const [delta, setDelta] = useState("");
  const [reason, setReason] = useState("");
  const { state, send } = useBotWrite();
  const deltaError = delta.trim() ? deltaProblem(delta) : null;
  const clean = reason.trim();
  const reasonError = clean && (clean.length < 3 || clean.length > 120) ? "From 3 to 120 characters." : null;
  const ready = who && delta.trim() && !deltaError && clean && !reasonError;
  const total = state.step === "done" ? (state.data as { total?: number }).total : undefined;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready || !who) return;
    if (await send("POST", "/points", { userId: who.id, delta: Number(delta), reason: clean })) {
      setDelta("");
      setReason("");
    }
  }

  return (
    <Card as="section" aria-labelledby="points-award" className="min-w-0 p-4">
      <h2 id="points-award" className="panel-head">
        Award points
        <span className="hint">by hand</span>
      </h2>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <div className="grid grid-cols-1 gap-4 min-[760px]:grid-cols-2">
          <MemberPicker label="Member" value={who} onChange={setWho} />
          <Field label="Points" help="Negative to take points back." error={deltaError ?? undefined}>
            {({ id, describedBy }) => (
              <TextInput
                id={id}
                aria-describedby={describedBy}
                aria-invalid={deltaError ? true : undefined}
                type="number"
                inputMode="numeric"
                step={1}
                min={-1000}
                max={1000}
                value={delta}
                onChange={(e) => setDelta(e.target.value)}
              />
            )}
          </Field>
        </div>
        <Field
          label="Reason"
          help="Shown in the member's history. 3 to 120 characters."
          error={reasonError ?? undefined}
        >
          {({ id, describedBy }) => (
            <TextInput
              id={id}
              aria-describedby={describedBy}
              aria-invalid={reasonError ? true : undefined}
              value={reason}
              maxLength={120}
              onChange={(e) => setReason(e.target.value)}
            />
          )}
        </Field>
        <Button type="submit" disabled={!ready || state.step === "busy"}>
          {state.step === "busy" ? "Awarding…" : "Award"}
        </Button>
        <WriteResult state={state} done={total === undefined ? "Awarded." : `Awarded. Their total is now ${total}.`} />
      </form>
    </Card>
  );
}

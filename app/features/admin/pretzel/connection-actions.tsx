/**
 * Purpose: what a partner may do with one connection, under its label in the table: pause or resume it (the gateway
 *          blocks or unblocks its virtual key), check the key again with the provider, change the monthly budget, and
 *          revoke it (two steps: the key is deleted from the gateway and overwritten in Pretzel; its history stays).
 *          Shown only to whoever may manage it (Pretzel's `canManage`: the owner, or anyone for a team key).
 * Version: 0.1.0
 * Sprint:  Pretzel F1 (2026-11-01)
 */
"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { TextInput } from "@/components/ui/field";
import { WriteResult } from "../discord/form-bits";
import type { Connection } from "./schemas";
import { usePretzelWrite } from "./use-write";

type Checked = { ok: true; models: number } | { ok: false; error: string };

export function ConnectionActions({ c }: { c: Pick<Connection, "id" | "status" | "budget" | "label"> }) {
  const { state, send } = usePretzelWrite();
  const [budget, setBudget] = useState(c.budget === null ? "" : String(c.budget));
  const [editing, setEditing] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const busy = state.step === "busy";
  const path = `/connections/${c.id}` as const;
  const amount = budget.trim() === "" ? null : Number(budget);
  const budgetOk = amount === null || (Number.isFinite(amount) && amount >= 1 && amount <= 10_000);
  const checked = state.step === "done" ? (state.data as Checked | null) : null;

  if (c.status === "revoked") return null;
  return (
    <div className="mt-2 space-y-2">
      <div className="flex flex-wrap gap-1.5">
        <Button
          variant="secondary"
          small
          disabled={busy}
          onClick={() => send("PATCH", path, { status: c.status === "paused" ? "active" : "paused" })}
        >
          {c.status === "paused" ? "Resume" : "Pause"}
        </Button>
        <Button variant="secondary" small disabled={busy} onClick={() => send("POST", `${path}/check`)}>
          Check key
        </Button>
        <Button variant="secondary" small disabled={busy} onClick={() => setEditing((on) => !on)}>
          Budget
        </Button>
        {revoking ? (
          <>
            <Button variant="secondary" small disabled={busy} onClick={() => send("DELETE", path)}>
              Revoke “{c.label}” for good
            </Button>
            <Button variant="quiet" small onClick={() => setRevoking(false)}>
              Keep it
            </Button>
          </>
        ) : (
          <Button variant="quiet" small disabled={busy} onClick={() => setRevoking(true)}>
            Revoke…
          </Button>
        )}
      </div>
      {editing ? (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (budgetOk && (await send("PATCH", path, { budget: amount }))) setEditing(false);
          }}
        >
          <label htmlFor={`budget-${c.id}`} className="text-xs text-muted">
            US$ a month (empty: none)
          </label>
          <TextInput
            id={`budget-${c.id}`}
            inputMode="decimal"
            value={budget}
            onChange={(e) => setBudget(e.target.value)}
            aria-invalid={budgetOk ? undefined : true}
            className="max-w-32 min-h-9 py-1.5 text-sm"
          />
          <Button type="submit" variant="secondary" small disabled={busy || !budgetOk}>
            Save
          </Button>
        </form>
      ) : null}
      {checked && "ok" in checked ? (
        <p className="m-0 text-xs text-muted" aria-live="polite">
          {checked.ok ? `The key works: ${checked.models} models.` : `The key failed: ${checked.error}.`}
        </p>
      ) : (
        <WriteResult state={state} />
      )}
    </div>
  );
}

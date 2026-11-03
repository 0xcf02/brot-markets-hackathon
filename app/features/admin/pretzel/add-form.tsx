/**
 * Purpose: "Add an API key" on the Connections page: the provider, a label, the key itself (a password field, never
 *          remembered by the browser), an optional monthly budget and whether the key is the team's. Pretzel checks the
 *          key with its provider (listing the models, which spends nothing) before it keeps it sealed; the key is
 *          cleared from the form after a success and never shown again, only its last four characters.
 * Version: 0.1.0
 * Sprint:  Pretzel F1 (2026-11-01)
 */
"use client";

import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Select, TextInput } from "@/components/ui/field";
import { Toggle, WriteResult } from "../discord/form-bits";
import { PROVIDER_NAMES } from "./copy";
import { PROVIDERS, type Provider } from "./schemas";
import { usePretzelWrite } from "./use-write";

export function AddConnectionForm() {
  const [provider, setProvider] = useState<Provider>("anthropic");
  const [label, setLabel] = useState("");
  const [key, setKey] = useState("");
  const [budget, setBudget] = useState("");
  const [team, setTeam] = useState(false);
  const { state, send } = usePretzelWrite();
  const amount = budget.trim() === "" ? null : Number(budget);
  const budgetOk = amount === null || (Number.isFinite(amount) && amount >= 1 && amount <= 10_000);
  const ok = label.trim().length >= 1 && key.trim().length >= 20 && budgetOk;
  const wrong = (field: string) => (state.step === "failed" && state.field === field ? state.message : undefined);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!ok) return;
    const body = { provider, label: label.trim(), key: key.trim(), budget: amount, team };
    if (await send("POST", "/connections", body)) {
      setKey("");
      setLabel("");
      setBudget("");
    }
  }

  return (
    <Card as="section" aria-labelledby="pretzel-add" className="min-w-0 p-4">
      <h2 id="pretzel-add" className="panel-head">
        Add an API key
        <span className="hint">checked with the provider first</span>
      </h2>
      <form onSubmit={submit} className="space-y-4" noValidate autoComplete="off">
        <div className="grid grid-cols-1 gap-4 min-[760px]:grid-cols-2">
          <Field label="Provider">
            {({ id }) => (
              <Select
                id={id}
                value={provider}
                onChange={(e) => setProvider(e.target.value as Provider)}
                className="min-h-11 w-full text-base"
              >
                {PROVIDERS.map((p) => (
                  <option key={p} value={p}>
                    {PROVIDER_NAMES[p]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Label" help="How the team will see it, such as “Lucas images”." error={wrong("label")}>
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
          <Field
            label="API key"
            help="Pasted once. Pretzel keeps it sealed and shows only its last four characters."
            error={wrong("key")}
          >
            {({ id, describedBy }) => (
              <TextInput
                id={id}
                type="password"
                autoComplete="new-password"
                spellCheck={false}
                aria-describedby={describedBy}
                aria-invalid={wrong("key") ? true : undefined}
                value={key}
                onChange={(e) => setKey(e.target.value)}
              />
            )}
          </Field>
          <Field
            label="Monthly budget in US$ (optional)"
            help="The gateway stops this key at the budget; Discord hears at 80% and 100%."
            error={budgetOk ? wrong("budget") : "From US$1 to US$10,000."}
          >
            {({ id, describedBy }) => (
              <TextInput
                id={id}
                inputMode="decimal"
                aria-describedby={describedBy}
                value={budget}
                onChange={(e) => setBudget(e.target.value)}
              />
            )}
          </Field>
        </div>
        <Toggle
          id="pretzel-team"
          label="The team's key"
          help="Any partner may manage it. Off: only you may pause, change or revoke it."
          checked={team}
          onChange={setTeam}
        />
        <Button type="submit" disabled={!ok || state.step === "busy"}>
          {state.step === "busy" ? "Checking the key…" : "Check and add"}
        </Button>
        <WriteResult state={state} done="Key added. Agents can use it through Pretzel now." />
      </form>
    </Card>
  );
}

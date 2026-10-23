/**
 * Purpose: one group of the bot's settings as a form (settings-fields.ts): whole numbers bounded by the limits the bot
 *          sent (never written here), switches and choices; only the fields that changed are sent, as PUT /settings
 *          `{ group: { field: value } }`, and the bot applies them at once. A value out of its limits is said under its
 *          field before anything is sent; the bot's own refusal names its field too.
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
"use client";

import { useId, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Select, TextInput } from "@/components/ui/field";
import { DISCORD } from "./copy";
import { Toggle, WriteResult } from "./form-bits";
import type { Limits } from "./schemas";
import type { SettingsField, SettingsGroup } from "./settings-fields";
import { useBotWrite } from "./use-bot-write";

type Value = number | boolean | string;

type Props = {
  group: SettingsGroup;
  title: string;
  hint?: string;
  fields: readonly SettingsField[];
  values: Record<string, Value>;
  limits: Limits;
};

/** The field's problem in words, or null: a whole number inside the bot's limits. */
function problem(raw: string, limit: { min: number; max: number } | undefined): string | null {
  if (!/^-?\d+$/.test(raw.trim())) return "Write a whole number.";
  const n = Number(raw);
  if (limit && (n < limit.min || n > limit.max)) return `Between ${limit.min} and ${limit.max}.`;
  return null;
}

export function SettingsForm({ group, title, hint, fields, values, limits }: Props) {
  const id = useId();
  const [draft, setDraft] = useState<Record<string, Value>>(() =>
    Object.fromEntries(fields.map((f) => [f.key, f.kind === "number" ? String(values[f.key]) : values[f.key]])),
  );
  const { state, send } = useBotWrite();
  const limitOf = (key: string) => limits[`${group}.${key}`];
  const errors = Object.fromEntries(
    fields.flatMap((f) => (f.kind === "number" ? [[f.key, problem(String(draft[f.key]), limitOf(f.key))]] : [])),
  ) as Record<string, string | null>;
  const valueOf = (f: SettingsField) => (f.kind === "number" ? Number(draft[f.key]) : draft[f.key]);
  const changed = fields.filter((f) => valueOf(f) !== values[f.key]);
  const invalid = Object.values(errors).some(Boolean);
  const set = (key: string, value: Value) => setDraft((d) => ({ ...d, [key]: value }));
  const botField = state.step === "failed" ? state.field : null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (invalid || changed.length === 0) return;
    await send("PUT", "/settings", { [group]: Object.fromEntries(changed.map((f) => [f.key, valueOf(f)])) });
  }

  return (
    <Card as="section" aria-labelledby={`${id}-title`} className="min-w-0 p-4">
      <h2 id={`${id}-title`} className="panel-head">
        {title}
        {hint ? <span className="hint">{hint}</span> : null}
      </h2>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <div className="grid grid-cols-1 gap-4 min-[760px]:grid-cols-2">
          {fields.map((f) => {
            const fromBot = botField === `${group}.${f.key}` && state.step === "failed" ? state.message : undefined;
            if (f.kind === "toggle")
              return (
                <Toggle
                  key={f.key}
                  id={`${id}-${f.key}`}
                  label={f.label}
                  help={fromBot ?? f.help}
                  checked={Boolean(draft[f.key])}
                  onChange={(on) => set(f.key, on)}
                />
              );
            if (f.kind === "choice")
              return (
                <Field key={f.key} label={f.label} help={f.help} error={fromBot}>
                  {({ id: fid, describedBy }) => (
                    <Select
                      id={fid}
                      aria-describedby={describedBy}
                      value={String(draft[f.key])}
                      onChange={(e) => set(f.key, e.target.value)}
                      className="min-h-11 w-full text-sm"
                    >
                      {f.options.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
              );
            const limit = limitOf(f.key);
            const range = limit ? ` Between ${limit.min} and ${limit.max} ${f.unit}.` : "";
            const error = errors[f.key] ?? fromBot;
            return (
              <Field key={f.key} label={`${f.label} (${f.unit})`} help={`${f.help}${range}`} error={error ?? undefined}>
                {({ id: fid, describedBy }) => (
                  <TextInput
                    id={fid}
                    aria-describedby={describedBy}
                    aria-invalid={error ? true : undefined}
                    type="number"
                    inputMode="numeric"
                    step={1}
                    min={limit?.min}
                    max={limit?.max}
                    value={String(draft[f.key])}
                    onChange={(e) => set(f.key, e.target.value)}
                  />
                )}
              </Field>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={invalid || changed.length === 0 || state.step === "busy"}>
            {state.step === "busy" ? DISCORD.saving : DISCORD.save}
          </Button>
          {changed.length > 0 ? <span className="text-xs text-dim">{changed.length} changed</span> : null}
        </div>
        <WriteResult state={state} />
      </form>
    </Card>
  );
}

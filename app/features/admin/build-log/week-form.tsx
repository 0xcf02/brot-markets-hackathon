/**
 * Purpose: the week's form: the number and Monday, the two chain figures (pre-filled from the indexer, editable), the
 *          figures the team types (partner projects, the community by channel, bugs fixed) and the two lists, one line
 *          per item; every change redraws the card, Save checks the whole week and names the first wrong field.
 * Version: 0.1.0
 * Sprint:  the build log (outside the roadmap; asked by Lucas on 2026-11-06)
 */
"use client";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, TextInput } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { FIELDS, SHARE } from "./copy";
import { fieldOfPath, type FormState, type NumberField } from "./form-state";
import { LINE_MAX } from "./schemas";

type Props = {
  form: FormState;
  onChange: (next: FormState) => void;
  onSave: () => void;
  busy: boolean;
  /** The field the last check refused ("partners.talking", "releases.1"…) and why. */
  error: { field: string; message: string } | null;
  failure: string | null;
  notes: string[];
};

const GROUPS: { title: string; fields: NumberField[] }[] = [
  { title: "From the chain", fields: ["bakers", "campaigns"] },
  { title: "Partner projects", fields: ["talking", "confirmed"] },
  { title: "Community", fields: ["discord", "x", "waitlist"] },
  { title: "This week", fields: ["bugsFixed"] },
];

const AREA =
  "w-full rounded-sm border border-field-line bg-bg px-3 py-2.5 text-sm text-text aria-[invalid=true]:border-error";

export function WeekForm({ form, onChange, onSave, busy, error, failure, notes }: Props) {
  const wrong = error ? fieldOfPath(error.field) : null;
  const errorOf = (name: string) => (wrong === name ? error?.message : undefined);
  const set = (name: keyof FormState, value: string) => onChange({ ...form, [name]: value });

  const number = (name: NumberField) => (
    <Field key={name} label={FIELDS[name]} error={errorOf(name)}>
      {({ id, describedBy }) => (
        <TextInput
          id={id}
          inputMode="numeric"
          aria-describedby={describedBy}
          aria-invalid={wrong === name}
          value={form[name]}
          onChange={(e) => set(name, e.target.value)}
        />
      )}
    </Field>
  );

  const list = (name: "releases" | "bugs") => (
    <Field label={FIELDS[name]} help={`${LINE_MAX} characters a line at most.`} error={errorOf(name)}>
      {({ id, describedBy }) => (
        <textarea
          id={id}
          rows={3}
          aria-describedby={describedBy}
          aria-invalid={wrong === name}
          className={AREA}
          value={form[name]}
          onChange={(e) => set(name, e.target.value)}
        />
      )}
    </Field>
  );

  return (
    <Card as="section" className="flex min-w-0 flex-col gap-4 p-4" data-testid="build-log-form">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          onSave();
        }}
      >
        <div className="grid grid-cols-2 gap-3">
          {number("week")}
          <Field label={FIELDS.starts} error={errorOf("starts")}>
            {({ id, describedBy }) => (
              <TextInput
                id={id}
                type="date"
                aria-describedby={describedBy}
                value={form.starts}
                onChange={(e) => set("starts", e.target.value)}
              />
            )}
          </Field>
        </div>
        {GROUPS.map((g) => (
          <fieldset key={g.title} className="m-0 grid grid-cols-1 gap-3 border-0 p-0 sm:grid-cols-3">
            <legend className="mb-2 text-[13px] font-semibold text-text">{g.title}</legend>
            {g.fields.map(number)}
          </fieldset>
        ))}
        {list("releases")}
        {list("bugs")}
        {notes.map((n) => (
          <p key={n} className="m-0 text-xs text-muted">
            {n}
          </p>
        ))}
        {failure ? <Notice tone="danger">{failure}</Notice> : null}
        <div>
          <Button type="submit" disabled={busy} data-testid="build-log-save">
            {busy ? SHARE.saving : SHARE.save}
          </Button>
        </div>
      </form>
    </Card>
  );
}

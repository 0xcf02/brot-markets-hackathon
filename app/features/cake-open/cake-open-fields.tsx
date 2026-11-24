/**
 * Purpose: the fields of kind 19's creation box (Sprint 47's open item 3): the shape from the closed list (only the
 *          shapes whose format the config has switched on), each answer's subjects (a price from the feeds Brot records
 *          on devnet, a stake pool by its address, the reviewed pools offered as suggestions), F2's line, and the days
 *          until the end. Every change only edits the draft; ./reads.ts and the program decide.
 * Version: 0.1.0
 * Sprint:  48 (lane qw)
 */
"use client";

import { useId } from "react";

import { Field, Select, TextInput } from "@/components/ui/field";
import { InfoTip } from "@/components/ui/info-tip";
import { cakePriceFeeds } from "../cake/feeds";
import type { KnownName } from "../open-campaign/names";
import { CAKE_OPEN } from "./copy";
import { isLine, isPools, sideLimits, specOf, withShape, type CakeDraft, type CakeShape } from "./question";
import { SubjectSource } from "@brot/sdk/read";

export type SetDraft = (change: (d: CakeDraft) => CakeDraft) => void;

/** The shape picker: one radio per shape the config has switched on. */
export function ShapePicker(p: { offered: CakeShape[]; draft: CakeDraft; setDraft: SetDraft }) {
  const { offered, draft, setDraft } = p;
  const id = useId();
  return (
    <fieldset className="space-y-1.5" data-testid="cake-open-shapes">
      <legend className="mb-1 text-xs font-medium text-muted">{CAKE_OPEN.shapeLegend}</legend>
      {offered.map((shape) => (
        <label key={shape} className="flex cursor-pointer items-center gap-2 text-sm">
          <input
            type="radio"
            name={`${id}-shape`}
            checked={draft.shape === shape}
            onChange={() => setDraft((d) => withShape(d, shape))}
            className="size-4 accent-[var(--accent)]"
          />
          {CAKE_OPEN.shapes[shape]}
        </label>
      ))}
    </fieldset>
  );
}

/** A price answer: one of the feeds Brot records on devnet. */
function FeedSelect({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <Field label={label}>
      {({ id }) => (
        <Select id={id} value={value} onChange={(e) => onChange(e.target.value)} className="min-h-11 text-base">
          {cakePriceFeeds().map((f) => (
            <option key={f.index} value={String(f.index)}>
              {f.label.replace(/\/USD$/, "")}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}

/** A pool answer: addresses, one per line, the reviewed pools offered as suggestions. */
function PoolLines(p: {
  label: string;
  values: readonly string[];
  most: number;
  list: string;
  onChange: (v: string[]) => void;
}) {
  const text = p.values.join("\n");
  return (
    <Field label={p.label} help={CAKE_OPEN.poolsTip}>
      {({ id, describedBy }) =>
        p.most === 1 ? (
          <TextInput
            id={id}
            aria-describedby={describedBy}
            list={p.list}
            value={p.values[0] ?? ""}
            spellCheck={false}
            onChange={(e) => p.onChange([e.target.value])}
          />
        ) : (
          <textarea
            id={id}
            aria-describedby={describedBy}
            rows={Math.min(p.most, 4)}
            value={text}
            spellCheck={false}
            onChange={(e) => p.onChange(e.target.value.split(/\r?\n/))}
            className="w-full rounded-sm border border-field-line bg-bg px-3 py-2.5 font-mono text-sm text-text"
          />
        )
      }
    </Field>
  );
}

/** Each answer's subjects, the line, and the days until the end. */
export function CakeFields({ draft, setDraft, pools }: { draft: CakeDraft; setDraft: SetDraft; pools: KnownName[] }) {
  const list = useId();
  const [mostA, mostB] = sideLimits(draft.shape);
  const pool = isPools(draft.shape);
  const rate = specOf(draft.shape).source === SubjectSource.StakePoolYield;
  return (
    <div className="grid grid-cols-1 gap-3 min-[600px]:grid-cols-2" data-testid="cake-open-fields">
      {pool ? (
        <datalist id={list}>
          {pools.map((n) => (
            <option key={n.address} value={n.address}>
              {n.name}
            </option>
          ))}
        </datalist>
      ) : null}
      {pool ? (
        <PoolLines
          label={isLine(draft.shape) ? CAKE_OPEN.pools : CAKE_OPEN.sideA}
          values={draft.a}
          most={mostA}
          list={list}
          onChange={(a) => setDraft((d) => ({ ...d, a }))}
        />
      ) : (
        <FeedSelect
          label={CAKE_OPEN.sideA}
          value={draft.a[0] ?? ""}
          onChange={(v) => setDraft((d) => ({ ...d, a: [v] }))}
        />
      )}
      {mostB === 0 ? null : pool ? (
        <PoolLines
          label={CAKE_OPEN.sideB}
          values={draft.b}
          most={mostB}
          list={list}
          onChange={(b) => setDraft((d) => ({ ...d, b }))}
        />
      ) : (
        <FeedSelect
          label={CAKE_OPEN.sideB}
          value={draft.b[0] ?? ""}
          onChange={(v) => setDraft((d) => ({ ...d, b: [v] }))}
        />
      )}
      {isLine(draft.shape) ? (
        <Field label={rate ? CAKE_OPEN.lineRate : CAKE_OPEN.lineSize} help={CAKE_OPEN.lineTip}>
          {({ id, describedBy }) => (
            <TextInput
              id={id}
              aria-describedby={describedBy}
              inputMode="decimal"
              value={draft.line}
              onChange={(e) => setDraft((d) => ({ ...d, line: e.target.value }))}
            />
          )}
        </Field>
      ) : null}
      <div className="flex items-end gap-1.5">
        <Field label={CAKE_OPEN.days}>
          {({ id }) => (
            <TextInput
              id={id}
              inputMode="numeric"
              value={draft.days}
              onChange={(e) => setDraft((d) => ({ ...d, days: e.target.value }))}
            />
          )}
        </Field>
        {pool ? <InfoTip label={CAKE_OPEN.days}>{CAKE_OPEN.poolDaysTip}</InfoTip> : null}
      </div>
    </div>
  );
}

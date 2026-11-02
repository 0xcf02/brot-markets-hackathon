/**
 * Purpose: a board's filter bar (docs/technical/BRIOCHE.md, Q4): words in the title or `#number` (the F key focuses it,
 *          Escape leaves it), the partners as toggles, one label, and the due state (late, today, this week, no date).
 *          While any filter is on it says how many cards show and offers to clear them. The address keeps the filters
 *          (filters.ts), so a link opens the same view.
 * Version: 0.1.0
 * Sprint:  Brioche Q4, 2026-11-02
 */
"use client";

import { X } from "lucide-react";

import { cx } from "@/components/ui/cx";
import { VIEWS_COPY } from "./copy-views";
import { DUES, type DueFilter, type Filters, isFiltered, NO_FILTERS } from "./filters";
import { PALETTE } from "./palette";
import type { Label, Member } from "./types";

const F = VIEWS_COPY.filters;
type Props = {
  filters: Filters;
  onChange: (f: Filters) => void;
  members: readonly Member[];
  labels: readonly Label[];
  shown: number;
  all: number;
};

const field = "min-h-9 rounded-sm border border-field-line bg-panel px-2.5 text-sm text-text";

export function FilterBar({ filters, onChange, members, labels, shown, all }: Props) {
  const set = (patch: Partial<Filters>) => onChange({ ...filters, ...patch });
  const has = (role: string) => filters.who.some((r) => r.toLowerCase() === role.toLowerCase());
  const toggle = (role: string) =>
    set({ who: has(role) ? filters.who.filter((r) => r.toLowerCase() !== role.toLowerCase()) : [...filters.who, role] });
  return (
    <div role="search" aria-label={F.label} className="flex flex-wrap items-center gap-2" data-testid="brioche-filters">
      <input
        id="brioche-filter-q"
        type="search"
        value={filters.q}
        maxLength={100}
        placeholder={F.text}
        aria-label={F.text}
        onChange={(e) => set({ q: e.target.value })}
        onKeyDown={(e) => e.key === "Escape" && e.currentTarget.blur()}
        className={cx(field, "w-full sm:w-60")}
      />
      <div role="group" aria-label={F.who} className="flex flex-wrap items-center gap-1">
        {members.map((m) => (
          <button
            key={m.wallet}
            type="button"
            aria-pressed={has(m.role)}
            onClick={() => toggle(m.role)}
            className={cx(
              "min-h-9 rounded-full border px-3 text-xs font-semibold",
              has(m.role) ? "border-transparent bg-pressed-bg text-pressed-fg" : "border-line text-muted hover:text-text",
            )}
          >
            {m.role}
          </button>
        ))}
      </div>
      <select aria-label={F.labelPick} value={filters.label ?? ""} onChange={(e) => set({ label: e.target.value || null })} className={field}>
        <option value="">{F.labelAny}</option>
        {labels.map((l) => (
          <option key={l.id} value={l.id}>
            {l.name || PALETTE[l.color].name}
          </option>
        ))}
      </select>
      <select
        aria-label={F.due}
        value={filters.due ?? ""}
        onChange={(e) => set({ due: (e.target.value || null) as DueFilter | null })}
        className={field}
      >
        <option value="">{F.dueAny}</option>
        {DUES.map((d) => (
          <option key={d} value={d}>
            {F[d]}
          </option>
        ))}
      </select>
      {isFiltered(filters) ? (
        <>
          <span className="text-xs text-muted" role="status">
            {F.showing(shown, all)}
          </span>
          <button
            type="button"
            onClick={() => onChange(NO_FILTERS)}
            className="inline-flex min-h-9 items-center gap-1 text-sm text-muted hover:text-text"
          >
            <X className="size-4" aria-hidden="true" />
            {F.clear}
          </button>
        </>
      ) : null}
    </div>
  );
}

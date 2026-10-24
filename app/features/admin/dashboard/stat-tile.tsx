/**
 * Purpose: one tile of the dashboard (the founders' reference, 2026-10-19): a label in sentence case, the figure in
 *          the brand's number face (Barlow Condensed, BRAND.md §5; proportional figures at this size), its exact value
 *          as a title, and one quiet line saying what it counts. Brot's own revenue wears the brand's orange; green
 *          stays for YES. And the page's one hero card, larger, with its side figures.
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
import type { ReactNode } from "react";

import { Card } from "@/components/ui/card";
import { cx } from "@/components/ui/cx";

export type Tile = { label: string; value: string; note: ReactNode; title?: string; accent?: boolean; testId: string };

export function StatTile({ label, value, note, title, accent, testId }: Tile) {
  return (
    <Card as="article" className="flex min-w-0 flex-col justify-center gap-1.5 p-4" data-testid={testId}>
      <h3 className="m-0 text-[13px] font-medium text-muted">{label}</h3>
      <p
        title={title}
        className={cx("m-0 font-display text-[32px] leading-none font-bold", accent ? "text-accent" : "text-text")}
      >
        {value}
      </p>
      <p className="m-0 text-xs text-dim">{note}</p>
    </Card>
  );
}

export function HeroCard(props: {
  label: string;
  value: string;
  title: string;
  note: string;
  side: readonly { term: string; value: string; title: string }[];
}) {
  return (
    <Card as="section" className="flex flex-wrap items-end justify-between gap-5 p-5" data-testid="admin-hero">
      <div className="min-w-0">
        <h2 className="m-0 text-[13px] font-medium text-muted">{props.label}</h2>
        <p title={props.title} className="m-0 mt-1 font-display text-6xl leading-none font-bold text-accent">
          {props.value}
        </p>
        <p className="m-0 mt-2 text-sm text-muted">{props.note}</p>
      </div>
      <dl className="m-0 flex flex-wrap gap-x-8 gap-y-2">
        {props.side.map((s) => (
          <div key={s.term}>
            <dt className="text-xs text-dim">{s.term}</dt>
            <dd title={s.title} className="m-0 font-display text-2xl font-bold text-text">
              {s.value}
            </dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

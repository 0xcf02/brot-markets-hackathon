/**
 * Purpose: one financial card of the dashboard: a label in sentence case, the figure in the brand's number face
 *          (Barlow Condensed, BRAND.md §5; proportional figures, never tabular at this size), its exact value as a
 *          title, and up to three quiet lines of detail as a list of term and value. The lead card of the page is
 *          larger (`lead`): one per view. Colour from the tokens only, so it holds in both themes.
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
import type { ReactNode } from "react";

import { Card } from "@/components/ui/card";
import { cx } from "@/components/ui/cx";

export type Detail = { term: string; value: string; title?: string };

export function MetricCard(props: {
  label: string;
  value: string;
  title?: string;
  icon?: ReactNode;
  details?: readonly Detail[];
  lead?: boolean;
  testId?: string;
}) {
  return (
    <Card as="article" className="flex min-w-0 flex-col gap-3 p-4" data-testid={props.testId}>
      <h3 className="m-0 flex items-center gap-2 text-[13px] font-medium text-muted">
        {props.icon ? <span className="text-dim [&>svg]:size-4">{props.icon}</span> : null}
        {props.label}
      </h3>
      <p
        title={props.title}
        className={cx("m-0 font-display leading-none font-bold text-text", props.lead ? "text-5xl" : "text-[34px]")}
      >
        {props.value}
      </p>
      {props.details?.length ? (
        <dl className="m-0 mt-auto grid gap-1 border-t border-line pt-3 text-xs">
          {props.details.map((d) => (
            <div key={d.term} className="flex items-baseline justify-between gap-3">
              <dt className="text-dim">{d.term}</dt>
              <dd title={d.title} className="m-0 text-right text-muted tabular-nums">
                {d.value}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
    </Card>
  );
}

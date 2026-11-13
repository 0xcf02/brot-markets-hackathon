/**
 * Purpose: a line of the creation box's money table (cost-section.tsx): the label and the amount; since the founder's
 *          /open redesign (2026-11-12) the line's note is in the label's "i", the total says its "at most" after its
 *          label, and the opening's line (`testId` "charge-line") carries its amount in bold, as the web smoke reads it.
 * Version: 0.1.0 (split from cost-section.tsx)
 * Sprint:  19 (site: open a campaign); outside the roadmap, 2026-11-12
 */
import type { ReactNode } from "react";

import { cx } from "@/components/ui/cx";
import { InfoTip } from "@/components/ui/info-tip";
import { SHORT } from "./copy-short";

export function MoneyRow({
  label,
  note,
  children,
  total,
  aside,
  testId,
}: {
  label: string;
  note?: string;
  children: ReactNode;
  total?: boolean;
  /** Said after the label, small: the total's "at most". */
  aside?: string;
  testId?: string;
}) {
  return (
    <div
      className={cx(
        "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 border-t border-line py-2 text-sm",
        total && "font-bold",
      )}
      data-testid={testId}
    >
      <dt className="flex flex-wrap items-center gap-x-1.5">
        {label}
        {aside ? <small className="text-xs font-normal text-muted">· {aside}</small> : null}
        {note ? <InfoTip label={SHORT.about(label)}>{note}</InfoTip> : null}
      </dt>
      <dd className={cx("text-right tabular-nums", total ? "font-display text-xl" : "font-semibold")}>
        {testId ? <b>{children}</b> : children}
      </dd>
    </div>
  );
}

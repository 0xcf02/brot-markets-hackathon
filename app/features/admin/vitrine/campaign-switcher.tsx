/**
 * Purpose: the row of campaigns on top of /admin/vitrine: each one a link to `?c=<id>` with its name, its state (in
 *          words beside the dot, so colour is never the only signal) and its dates, the one on screen marked with
 *          aria-current and the accent (none when the overview failed). Without the list, the one on screen alone.
 * Version: 0.1.0 (2026-11-07)
 * Sprint:  Vitrine by campaign (2026-11-07)
 */
import Link from "next/link";

import { cx } from "@/components/ui/cx";
import { Chip } from "../discord/chip";
import { CAMPAIGN, datesOf, STATUS } from "./copy-campaign";
import type { Campaign } from "./schemas-campaign";

type Props = { campaigns: readonly Campaign[] | null; current: Campaign | null };

export function CampaignSwitcher({ campaigns, current }: Props) {
  const list = campaigns ?? (current ? [current] : []);
  return (
    <nav aria-label={CAMPAIGN.switcher} className="min-w-0" data-testid="vitrine-campaigns">
      <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
        {list.map((c) => {
          const here = c.id === current?.id;
          return (
            <li key={c.id} className="min-w-0">
              <Link
                href={`/admin/vitrine?c=${c.id}`}
                aria-current={here ? "page" : undefined}
                className={cx(
                  "flex min-h-11 min-w-0 flex-col justify-center gap-0.5 rounded-sm border px-3 py-1.5",
                  "focus-visible:outline-2 focus-visible:outline-accent",
                  here ? "border-accent bg-pressed-bg" : "border-line hover:bg-row-hover",
                )}
              >
                <span className="flex min-w-0 items-center gap-2 text-[13px] font-semibold">
                  <span className="truncate">{c.name}</span>
                  <Chip tone={STATUS[c.status].tone}>{STATUS[c.status].label}</Chip>
                </span>
                <span className="text-[11px] text-dim">{datesOf(c)}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

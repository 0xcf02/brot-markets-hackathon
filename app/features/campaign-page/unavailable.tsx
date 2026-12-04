/**
 * Purpose: what the campaign page shows instead of the campaign when it cannot draw it: the load failed, or (Sprint 55) the campaign is of a
 *          kind the site does not draw (kind 16, a closed reader, or a byte no reader has), which would otherwise throw in `proofOf`. Split out of
 *          ./campaign-page.tsx to keep it under 200 lines.
 * Version: 0.1.0
 * Sprint:  55 (lane qw)
 */
import type { ReactNode } from "react";

import { EmptyState } from "@/components/ui/empty-state";

import { PAGE } from "./copy";
import { NO_PAGE } from "./copy-questions";
import { hasPage } from "./kind-names";
import type { PageState } from "./use-campaign-page";

/** The empty state to show for `state`, or `null` when the page can draw it. */
export function unavailableOf(state: PageState): ReactNode | null {
  if (state.status === "error") return <EmptyState title={PAGE.loadFailed}>{PAGE.loadFailedText}</EmptyState>;
  if (state.status === "ready" && !hasPage(state.data.campaign.kind))
    return <EmptyState title={NO_PAGE.title}>{NO_PAGE.text}</EmptyState>;
  return null;
}

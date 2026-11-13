/**
 * Purpose: the read API's closed campaigns (`/api/v1/closed-campaigns`; 2026-11-12), read by the home page's "Paid" and
 *          "Voided" chips and by a closed campaign's page: a campaign whose account the program closed after paying
 *          it, as the indexer's events still hold it. Every answer is checked against the shared zod schema, so a
 *          shape that drifted is an error here, never half a list. `loadAllClosed` reads the pages in order (newest
 *          close first) up to a bound. Read-only; it names a campaign, never a wallet. Kept apart from api-client.ts,
 *          which is at its size limit.
 * Version: 0.1.0
 * Sprint:  10 (site: campaign list); the closed campaigns' history
 */
import { ClosedCampaignsSchema, type ClosedCampaign, type ClosedCampaigns } from "@brot/sdk/schemas";

import { API_BASE, ApiError, type FetchLike } from "./api-client";

export type ClosedQuery = { campaign?: string; opening?: number; limit?: number; offset?: number };
type Options = { base?: string; fetch?: FetchLike };

/** One page of the closed campaigns; throws an `ApiError` with the API's own code on a refusal. */
export async function listClosedCampaigns(query: ClosedQuery = {}, options: Options = {}): Promise<ClosedCampaigns> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) if (value !== undefined) params.set(key, String(value));
  const base = (options.base ?? API_BASE).replace(/\/+$/, "");
  const text = params.toString();
  const url = `${base}/api/v1/closed-campaigns${text ? `?${text}` : ""}`;
  let response: Response;
  try {
    response = await (options.fetch ?? ((input, init) => fetch(input, init)))(url, {
      headers: { accept: "application/json" },
      cache: "no-store",
    });
  } catch {
    throw new ApiError("unreachable", 0, "the read API did not answer");
  }
  const body: unknown = await response.json().catch(() => null);
  if (response.status === 200) return ClosedCampaignsSchema.parse(body);
  const error = (body as { error?: { code?: string; message?: string } } | null)?.error;
  throw new ApiError(error?.code ?? "http_error", response.status, error?.message ?? `HTTP ${response.status}`);
}

const PAGE = 100;
/** A bound on the pages of one read (2,000 campaigns); the list says so when the total is past it. */
export const CLOSED_PAGES_MAX = 20;

/** Every closed campaign, newest close first; `complete` is false when more than the bound exist. */
export async function loadAllClosed(
  options: Options = {},
): Promise<{ items: ClosedCampaign[]; asOfSlot: string; complete: boolean }> {
  const first = await listClosedCampaigns({ limit: PAGE, offset: 0 }, options);
  const items = [...first.items];
  for (let page = 1; items.length < first.total && page < CLOSED_PAGES_MAX; page += 1) {
    const next = await listClosedCampaigns({ limit: PAGE, offset: page * PAGE }, options);
    if (next.items.length === 0) break;
    items.push(...next.items);
  }
  return { items, asOfSlot: first.as_of_slot, complete: items.length >= first.total };
}

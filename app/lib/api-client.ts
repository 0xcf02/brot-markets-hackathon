/**
 * Purpose: a read-only client for the read API (`services/api`, /api/v1): health, the campaign list, one campaign,
 *          since Sprint 13 the devnet leaderboard, and a campaign's activity, which the API forwards to the indexer.
 *          Typed from the API's JSON; it imports no server code. Each call returns the body or throws an ApiError with
 *          the API's own code. The base URL comes from NEXT_PUBLIC_API_URL; nothing secret is sent or kept.
 * Version: 0.3.0 (a campaign's activity, for "My campaigns"; 0.2.0, Sprint 13: the leaderboard)
 * Sprint:  09 (site shell, theme and wallet); 13
 */

import { CampaignPayoutsSchema, type CakeNames, type CampaignPayouts } from "@brot/sdk/schemas";

export type Health = {
  status: "starting" | "ok" | "stale";
  cluster: "devnet" | "local";
  schema_version: number;
  as_of_slot: string | null;
  taken_at: string | null;
  campaigns_total: number | null;
  last_refresh_error: string | null;
};

export type PublicState = "open" | "closed" | "in_review" | "paid" | "void";
export type ListState = PublicState | "active" | "resolved";

export type Campaign = {
  address: string;
  id: string;
  state: PublicState;
  kind: string;
  status: string;
  outcome: string;
  creator: string;
  creator_is_team: boolean;
  pool_yes: string | null;
  pool_no: string | null;
  prize_lamports: string | null;
  /** v5: the prizes sponsors added (their pot parts); absent from an older API. */
  sponsors?: { prize_lamports: string | null } | null;
  entries_close_at: string | null;
  deadline_at: string | null;
  review_ends_at: string | null;
  resolved_at: string | null;
  target: string | null;
  metric_account: string;
  feed_id: string;
  direction: "Above" | "Below" | "unknown";
  price_exponent: number;
  opens_at: string | null;
  entries_count: number;
  fee_bps: number;
  one_sided_fee_bps: number;
  creator_share_bps: number;
  /** Sprint 37b: the campaign's currency, once the read API names it (lane s37a); absent, a SOL campaign. */
  currency?: string | number;
  /** 2026-11-13: how it was settled once finalized ("Split", "OneSided", "Refund"); null before, absent from an older API. */
  settle_mode?: string | null;
  /** Sprint 49: what names a kind 19 campaign's answers (the indexer's word); null or absent on any other. */
  cake?: CakeNames | null;
};

export type CampaignList = {
  as_of_slot: string;
  chain_time: string;
  total: number;
  offset: number;
  limit: number;
  campaigns: Campaign[];
};

export type ListQuery = { state?: ListState; limit?: number; offset?: number };

/** One wallet's line of the devnet leaderboard (Sprint 13): its rank and points; no count of campaigns entered (2026-10-29). */
export type PointsLine = { rank: number | null; wallet: string; points: number };

export type Leaderboard = {
  as_of_slot: string;
  chain_time: string;
  /** False while some of the program's transactions wait for a later read. */
  complete: boolean;
  rule: string;
  total: number;
  offset: number;
  limit: number;
  rows: PointsLine[];
};

/** One item of a campaign's activity on the indexer (Sprint 08): an entry, a settlement, or another event by name. */
export type ActivityItem =
  | { type: "entry"; block_time: string | null; seq: string; baker: string; side: "yes" | "no"; amount: string }
  | {
      type: "settlement";
      block_time: string | null;
      recipient: string;
      role: "baker" | "creator" | "opener";
      paid: string;
    }
  | { type: "event"; block_time: string | null; name: string };

/** A page of a campaign's activity, oldest first; `next_before` asks for the page before it, null on the first. */
export type ActivityPage = {
  as_of_slot: string;
  chain_time: string | null;
  campaign: string;
  opening: number;
  items: ActivityItem[];
  next_before: string | null;
};

export class ApiError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export function createApiClient(options: { base: string; fetch?: FetchLike }) {
  const fetchFn: FetchLike = options.fetch ?? ((input, init) => fetch(input, init));
  const base = options.base.replace(/\/+$/, "");

  async function read<T>(path: string, query?: URLSearchParams): Promise<{ status: number; body: T }> {
    const url = `${base}${path}${query && query.toString() ? `?${query}` : ""}`;
    let response: Response;
    try {
      response = await fetchFn(url, { headers: { accept: "application/json" }, cache: "no-store" });
    } catch {
      throw new ApiError("unreachable", 0, "the read API did not answer");
    }
    const body = (await response.json().catch(() => null)) as
      T | { error?: { code?: string; message?: string } } | null;
    return { status: response.status, body: body as T };
  }

  function fail(status: number, body: unknown): never {
    const error = (body as { error?: { code?: string; message?: string } } | null)?.error;
    throw new ApiError(error?.code ?? "http_error", status, error?.message ?? `HTTP ${status}`);
  }

  return {
    /** Health answers 503 while starting; that body is returned, not thrown, so the shell can show the state. */
    async getHealth(): Promise<Health> {
      const { status, body } = await read<Health>("/api/v1/health");
      if (status === 200 || status === 503) return body;
      return fail(status, body);
    },
    async listCampaigns(query: ListQuery = {}): Promise<CampaignList> {
      const params = new URLSearchParams();
      if (query.state) params.set("state", query.state);
      if (query.limit !== undefined) params.set("limit", String(query.limit));
      if (query.offset !== undefined) params.set("offset", String(query.offset));
      const { status, body } = await read<CampaignList>("/api/v1/campaigns", params);
      if (status === 200) return body;
      return fail(status, body);
    },
    async getCampaign(address: string): Promise<Campaign> {
      const { status, body } = await read<{ campaign: Campaign }>(`/api/v1/campaigns/${encodeURIComponent(address)}`);
      if (status === 200) return (body as { campaign: Campaign }).campaign;
      return fail(status, body);
    },
    /** A campaign's activity on the indexer, the newest page first. It names the campaign, never a wallet. */
    async getCampaignActivity(address: string, query: { limit?: number; before?: string } = {}): Promise<ActivityPage> {
      const params = new URLSearchParams();
      if (query.limit !== undefined) params.set("limit", String(query.limit));
      if (query.before !== undefined) params.set("before", query.before);
      const path = `/api/v1/campaigns/${encodeURIComponent(address)}/activity`;
      const { status, body } = await read<ActivityPage>(path, params);
      if (status === 200) return body;
      return fail(status, body);
    },
    /**
     * Sprint 37b: one opening's USDC payouts on the indexer, checked against the shared schema: where each part went
     * (the ATA, the escrow, or reserved for a missing account). It names the campaign, never a wallet.
     */
    async getCampaignPayouts(address: string, query: { limit?: number } = {}): Promise<CampaignPayouts> {
      const params = new URLSearchParams();
      if (query.limit !== undefined) params.set("limit", String(query.limit));
      const { status, body } = await read<unknown>(`/api/v1/campaigns/${encodeURIComponent(address)}/payouts`, params);
      if (status === 200) return CampaignPayoutsSchema.parse(body);
      return fail(status, body);
    },
    /** The ranked wallets, a page at a time. It sends no wallet: the page finds its own line in the list. */
    async getLeaderboard(query: { limit?: number; offset?: number } = {}): Promise<Leaderboard> {
      const params = new URLSearchParams();
      if (query.limit !== undefined) params.set("limit", String(query.limit));
      if (query.offset !== undefined) params.set("offset", String(query.offset));
      const { status, body } = await read<Leaderboard>("/api/v1/leaderboard", params);
      if (status === 200) return body;
      return fail(status, body);
    },
  };
}

/** True only when the read API reports itself fresh. The shell uses it to show or hide the entry panel and the box. */
export const entriesAllowed = (health: Pick<Health, "status"> | null | undefined): boolean => health?.status === "ok";

export const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:4220";
export const api = createApiClient({ base: API_BASE });

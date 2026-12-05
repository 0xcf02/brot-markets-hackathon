/**
 * Purpose: the read API's pot routes for the site (QUESTION-FORMATS-SPEC 1.0.5 section 9; Sprint 50, lane qs's routes,
 *          forwarded by the read API with their paths and queries unchanged): the open and closed lists, one pot and one shared
 *          win, each parsed by the shared zod schemas (`@brot/sdk/schemas`), where one odd item never fails its list
 *          (`potSummaryOf`). Read only; nothing secret is sent and NO wallet is: a request carries a pot's address and a page, never
 *          a wallet (Sprint 51 dropped the wallet's own route from the client; its rows are built in the browser). A pot surface
 *          calls these only while a pot format is on (`app/features/pot/gate.ts`).
 * Version: 0.2.0 (Sprint 51: no route takes a wallet; 0.1.0)
 * Sprint:  50 (lane qw); 51
 */
import {
  PotAnswerSchema,
  PotWinSchema,
  potSummaryOf,
  type PotAnswer,
  type PotSummary,
  type PotWin,
} from "@brot/sdk/schemas";
import { z } from "zod";

import { API_BASE, ApiError, type FetchLike } from "./api-client";

export function createPotApi(options: { base: string; fetch?: FetchLike }) {
  const fetchFn: FetchLike = options.fetch ?? ((input, init) => fetch(input, init));
  const base = options.base.replace(/\/+$/, "");

  async function read(path: string, query: URLSearchParams = new URLSearchParams()): Promise<unknown> {
    const url = `${base}${path}${query.toString() ? `?${query}` : ""}`;
    let response: Response;
    try {
      response = await fetchFn(url, { headers: { accept: "application/json" }, cache: "no-store" });
    } catch {
      throw new ApiError("unreachable", 0, "the read API did not answer");
    }
    const body = (await response.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null;
    if (response.status === 200) return body;
    throw new ApiError(
      body?.error?.code ?? "http_error",
      response.status,
      body?.error?.message ?? `HTTP ${response.status}`,
    );
  }

  const items = (body: unknown): PotSummary[] =>
    z
      .object({ items: z.array(z.unknown()) })
      .parse(body)
      .items.flatMap((item) => potSummaryOf(item) ?? []);

  return {
    /** The open pots (`closed: false`), the closed ones (`true`, newest close first: "Answered recently" is its first page) or both. */
    async listPots(query: { closed?: boolean; limit?: number; offset?: number } = {}): Promise<PotSummary[]> {
      const params = new URLSearchParams();
      if (query.closed !== undefined) params.set("closed", String(query.closed));
      if (query.limit !== undefined) params.set("limit", String(query.limit));
      if (query.offset !== undefined) params.set("offset", String(query.offset));
      return items(await read("/api/v1/pots", params));
    },
    /** One pot, the latest opening of its address unless `opening` names one. */
    async getPot(address: string, opening?: number): Promise<PotAnswer> {
      const params = new URLSearchParams();
      if (opening !== undefined) params.set("opening", String(opening));
      return PotAnswerSchema.parse(await read(`/api/v1/pots/${encodeURIComponent(address)}`, params));
    },
    // No call here takes a wallet (Sprint 51, the privacy review's M2): a wallet's own rows are built in the browser from the
    // lists above and its own accounts and history (../features/pot/own-pots.ts), so its address is in no path and no query.
    /** One shared win by its key; only a win answers. */
    async getPotWin(key: string): Promise<PotWin> {
      return PotWinSchema.parse(await read(`/api/v1/pot-wins/${encodeURIComponent(key)}`));
    },
  };
}

export const potApi = createPotApi({ base: API_BASE });

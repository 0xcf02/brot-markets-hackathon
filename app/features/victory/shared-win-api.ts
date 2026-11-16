/**
 * Purpose: a shared win as the read API gives it (`/api/v1/wins/:key`, the indexer's shared-win.ts; 2026-11-16), read
 *          on the site's server for the link preview: the settlement's joins and payout, as the Victory Screen's rules
 *          count them (model.ts), and the closed campaign. The server reaches the API on its own machine
 *          (`BROT_API_INTERNAL_URL`, deploy/vps/v5-staging/site-build.conf), else at its public address. `null` for no
 *          such win (a 404: not a win, not closed yet, unknown); a throw for anything else, so a failed read is never
 *          drawn as a missing win. Server only.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (the Victory Screen's link preview, 2026-11-16)
 */
import { z } from "zod";
import { ClosedCampaignSchema, type ClosedCampaign } from "@brot/sdk/schemas";

import { API_BASE } from "@/lib/api-client";
import type { Win } from "./model";
import { isShareKey } from "./share-link";

const units = z.string().regex(/^\d{1,30}$/);
const SharedWinSchema = z.object({
  key: z.string(),
  put: z.object({ yes: units, no: units, turbo: units, voucher: units }),
  back: z.object({ amount: units, turbo: units }),
  settled_at: units.nullable(),
  campaign: ClosedCampaignSchema,
});

export type SharedWin = { win: Win; item: ClosedCampaign };

const TIMEOUT_MS = 4_000;

/** The shared win from the API's answer, in the screen's own terms. */
export function sharedWinOf(body: unknown): SharedWin {
  const a = SharedWinSchema.parse(body);
  const [signature, ix, inner] = a.key.split(".");
  return {
    win: {
      put: { yes: BigInt(a.put.yes), no: BigInt(a.put.no), turbo: BigInt(a.put.turbo), voucher: BigInt(a.put.voucher) },
      back: { amount: BigInt(a.back.amount), turbo: BigInt(a.back.turbo) },
      settledAt: a.settled_at === null ? null : BigInt(a.settled_at),
      key: { signature: signature!, ix: Number(ix), inner: Number(inner) },
    },
    item: a.campaign,
  };
}

export async function readSharedWin(key: string, fetcher: typeof fetch = fetch): Promise<SharedWin | null> {
  if (!isShareKey(key)) return null;
  const base = (process.env.BROT_API_INTERNAL_URL || API_BASE).replace(/\/$/, "");
  const response = await fetcher(`${base}/api/v1/wins/${key}`, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`the read API answered ${response.status} for a shared win`);
  return sharedWinOf(await response.json());
}

/**
 * Purpose: a shared pot win as the read API gives it (Sprint 52 [PROP: lane qs serves it; the shape is this file's, listed in
 *          `~/.cache/bt-orch/orch/s52-qw-needs-from-qs.txt`]: `GET /api/v1/pot-wins/:key`, the pot's twin of `/api/v1/wins/:key`), read on
 *          the site's server for the link preview and the card: the settlement's money (what the entry put in, and what came back with
 *          its Turbo) and the pot it settled in, as the pot's own route gives it. The key is a settlement's `<signature>.<ix>.<inner>`,
 *          public chain data, and names no wallet. `null` for no such win (a 404: not a win, not closed yet, unknown); a throw for
 *          anything else, so a failed read is never drawn as a missing win. Server only.
 * Version: 0.1.0
 * Sprint:  52 (lane qw)
 */
import { z } from "zod";
import { PotAnswerSchema, type PotAnswer } from "@brot/sdk/schemas";

import { API_BASE } from "@/lib/api-client";
import { closedQuestion } from "@/features/pot/closed-model";
import { answerNames } from "@/features/pot/list-model";
import type { PotWin } from "./pot-wins";
import { isShareKey } from "./share-link";

const units = z.string().regex(/^\d{1,30}$/);
const SharedPotWinSchema = z.object({
  key: z.string(),
  /** What the entry put into its answer, a voucher's part and its Turbo included. */
  put: units,
  back: z.object({ amount: units, turbo: units }),
  settled_at: units.nullable(),
  pot: PotAnswerSchema,
});

export type SharedPotWin = { win: PotWin; pot: PotAnswer; settledAt: bigint | null };

const TIMEOUT_MS = 4_000;

/** The shared win in the card's terms: it is a win only as `potWinOf` counts one (a split, more back than in, no demonstration). */
export function sharedPotWinOf(body: unknown): SharedPotWin | null {
  const a = SharedPotWinSchema.parse(body);
  const p = a.pot;
  const back = BigInt(a.back.amount) + BigInt(a.back.turbo);
  const net = back - BigInt(a.put);
  const winners = p.winners ?? [];
  if (p.house_demo !== false || p.settle_mode !== "Split" || p.void_reason || p.cancelled) return null;
  if (winners.length === 0 || net <= 0n) return null;
  return {
    pot: p,
    settledAt: a.settled_at === null ? null : BigInt(a.settled_at),
    win: {
      pot: p.pot,
      opening: p.opening,
      answers: [...winners],
      back,
      net,
      usdc: p.currency === "Usdc",
      question: closedQuestion(p, answerNames(p.names, p.pools.length)),
    },
  };
}

export async function readSharedPotWin(key: string, fetcher: typeof fetch = fetch): Promise<SharedPotWin | null> {
  if (!isShareKey(key)) return null;
  const base = (process.env.BROT_API_INTERNAL_URL || API_BASE).replace(/\/$/, "");
  const response = await fetcher(`${base}/api/v1/pot-wins/${key}`, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`the read API answered ${response.status} for a shared pot win`);
  return sharedPotWinOf(await response.json());
}

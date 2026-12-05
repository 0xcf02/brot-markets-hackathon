/**
 * Purpose: a shared pot win as the read API gives it (`GET /api/v1/pot-wins/:key`, served since Sprint 50, the pot's twin of
 *          `/api/v1/wins/:key`; the SDK's `PotWinSchema`, lane qs's `services/indexer/src/api/pot-shapes-detail.ts`), read on the site's
 *          server for the link preview and the card: what the wallet put into ALL its entries of the opening, on every answer it entered (`put.amount` and its Turbo; a
 *          voucher's part is not the wallet's own money and is not counted) and what came back, and the pot it settled in. The key is a
 *          settlement's `<signature>.<ix>.<inner>`, public chain data, and names no wallet. `answers` is the ENTRY's own answer, never the
 *          pot's winners. `null` for no such win (a 404: not a win, not closed yet, unknown, a house demonstration); a throw for anything
 *          else, so a failed read is never drawn as a missing win. Server only.
 * Version: 0.2.0 (Sprint 52's fix round: the route's real shape, `PotWinSchema`; 0.1.0 read a shape this file had proposed)
 * Sprint:  52 (lane qw)
 */
import { PotWinSchema, type PotSummary } from "@brot/sdk/schemas";

import { API_BASE } from "@/lib/api-client";
import { closedQuestion } from "@/features/pot/closed-model";
import { answerNames } from "@/features/pot/list-model";
import type { PotWin } from "./pot-wins";
import { isShareKey } from "./share-link";

export type SharedPotWin = { win: PotWin; pot: PotSummary; settledAt: bigint | null };

const TIMEOUT_MS = 4_000;

/** The shared win in the card's terms: it is a win only as `potWinOf` counts one (a split, more back than in, no demonstration). */
export function sharedPotWinOf(body: unknown): SharedPotWin | null {
  const a = PotWinSchema.parse(body);
  const p = a.pot;
  // The wallet's own money and its Turbo: a voucher's part is Brot's to give back, not the wallet's to count.
  const put = BigInt(a.put.amount) + BigInt(a.put.turbo);
  const back = BigInt(a.back.amount) + BigInt(a.back.turbo);
  const net = back - put;
  const winners = p.winners ?? [];
  if (p.house_demo !== false || p.settle_mode !== "Split" || p.void_reason || p.cancelled) return null;
  if (winners.length === 0 || net <= 0n) return null;
  return {
    pot: p,
    settledAt: a.settled_at === null || a.settled_at === undefined ? null : BigInt(a.settled_at),
    win: {
      pot: p.pot,
      opening: p.opening,
      answers: [a.answer],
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

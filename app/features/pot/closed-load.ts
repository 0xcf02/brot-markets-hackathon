/**
 * Purpose: what a closed pot's page reads (Sprint 51; the page Sprint 50 carried): a pot whose account is gone (`pot_close`) is
 *          read from the read API's own route (`GET /api/v1/pots/:address`, with `?opening=` for a given opening), which names no
 *          wallet; the chain only gives its clock (A-7). It is asked only once the config has said a pot format is on, and a pot
 *          whose format or sources the page would hide (./gate.ts: `potItemShown`) is `hidden`, as its live page would be. A route
 *          that holds no such pot, or one that is not closed, is `missing` (a live pot is read from the chain, ./load.ts).
 * Version: 0.1.0
 * Sprint:  51 (lane qw)
 */
import { readChainTime, type GlobalConfig, type SolanaRpc } from "@brot/sdk/read";
import type { PotAnswer } from "@brot/sdk/schemas";

import { ApiError } from "@/lib/api-client";
import { potApi } from "@/lib/api-pots";
import { potItemShown } from "./gate";

export type ClosedData = { answer: PotAnswer; now: bigint };
export type ClosedRead = { kind: "hidden" } | { kind: "missing" } | { kind: "closed"; data: ClosedData };

type Api = { getPot: (address: string, opening?: number) => Promise<PotAnswer> };

/** The closed pot at `at` (its `opening` when named), or why there is none to show; the wallet only decides the public view. */
export async function loadClosed(
  rpc: SolanaRpc,
  config: GlobalConfig,
  at: string,
  wallet: string | null,
  opening?: number,
  api: Api = potApi,
): Promise<ClosedRead> {
  let answer: PotAnswer;
  try {
    answer = await api.getPot(at, opening);
  } catch (error) {
    // The route has no such pot (404) or no longer answers as one: nothing to show. Any other failure is the caller's.
    if (error instanceof ApiError && (error.status === 404 || error.code === "not_found")) return { kind: "missing" };
    throw error;
  }
  if (answer.phase !== "closed" || answer.pot !== at) return { kind: "missing" };
  if (!potItemShown(config, answer.names, wallet)) return { kind: "hidden" };
  return { kind: "closed", data: { answer, now: (await readChainTime(rpc)).unixTimestamp } };
}

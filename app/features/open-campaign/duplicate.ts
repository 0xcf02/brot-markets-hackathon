/**
 * Purpose: one campaign per question (V5-PROGRAM-SPEC 1.0.5 §5.9; Sprint 34): the question key of the box's choice,
 *          computed by the SDK as the program computes it (`questionKey`, the deadline on the config's grid, none for
 *          the epoch kinds), its marker's address, and, when a marker lives there, the campaign it names, read so the
 *          box can point to it (`/c/<id>`) instead of only refusing `DuplicateQuestion`. Reads only. The key takes the
 *          draft's currency, as the program's does (D-011): the same question in SOL and in USDC are two questions.
 * Version: 0.1.1 (D-011: the draft's currency; 0.1.0, Sprint 34)
 * Sprint:  34 (the site for v5)
 */
import {
  AccountRefused,
  Currency,
  decodeCampaign,
  decodeQuestionMarker,
  Direction,
  fetchRaw,
  questionAddress,
  questionKey,
  sponsoredPriceAddress,
  type SolanaRpc,
} from "@brot/sdk/read";
import type { OpeningChoice } from "@brot/sdk/tx";

import type { Duplicate } from "./check-v5";

/** The marker's address for `choice` on a grid of `gridSecs`. */
export async function markerOf(choice: OpeningChoice, gridSecs: number) {
  const feedId = choice.feedId instanceof Uint8Array ? choice.feedId : new Uint8Array(32);
  const metricAccount = choice.metricAccount ?? (await sponsoredPriceAddress(feedId));
  const key = questionKey(
    {
      kind: choice.kind,
      direction: choice.direction ?? Direction.Above,
      metricAccount,
      target: choice.target,
      deadlineAt: choice.deadlineAt,
      epoch: choice.epoch ?? 0n,
      // D-011 (2026-11-11): the program keys the question on the opening's own currency (math/question.rs).
      currency: choice.currency ?? Currency.Sol,
    },
    gridSecs,
  );
  return questionAddress(key);
}

/** The campaign already asking `choice`'s question, or `null` when the question is free. */
export async function readDuplicate(rpc: SolanaRpc, choice: OpeningChoice, gridSecs: number): Promise<Duplicate | null> {
  const marker = await fetchRaw(rpc, await markerOf(choice, gridSecs));
  if (!marker || marker.data.length === 0) return null;
  try {
    const at = decodeQuestionMarker(marker).campaign;
    const raw = await fetchRaw(rpc, at);
    return { address: at, id: raw ? decodeCampaign(raw).id : -1n };
  } catch (error) {
    if (error instanceof AccountRefused) return null;
    throw error;
  }
}

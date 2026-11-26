/**
 * Purpose: what the indexer and the read routes SERVE of a pot the keeper drove (Sprint 51 fix round, lane qs; coordinator H3):
 *          the transactions the program landed on LiteSVM, read back through the in-process RPC as a node answers them, are
 *          ingested into an in-memory indexer file, and the pot's route is read at the step a test is at, so a format's served
 *          view is asserted against the program's own events and not against hand-built ones. `served` reads one pot
 *          (`/api/v1/pots/<pot>`) and checks the parts every format shares: complete, in the phase asked, the review window's
 *          end as the chain's own (null before the result).
 * Version: 0.1.0
 * Sprint:  51 (lane qs: the fix round)
 */
import { expect } from "bun:test";

import { readPot } from "../../../../tests/brot/questions-pot-kit";
import { handle } from "../../../indexer/src/api/routes";
import { openStore } from "../../../indexer/src/db/store";
import { createIngest } from "../../../indexer/src/ingest";
import { noLive } from "../../../indexer/tests/fake-chain";

type Keeper = { chain: { rpc: unknown } };

/** The indexer's file over the chain the keeper drove, read as far as it goes. */
export async function indexedOn(k: Keeper) {
  const store = openStore(":memory:");
  const ingest = createIngest(k.chain.rpc as never, store, { readLive: noLive, cluster: "devnet" });
  for (let i = 0; i < 6; i++) {
    const report = await ingest.refresh();
    if (report.listed === 0 && !report.waiting) break;
  }
  return store;
}

/** One route, parsed. */
export const getFrom = async (store: ReturnType<typeof openStore>, path: string) =>
  (await handle(store, new Request(`http://127.0.0.1:4201${path}`), { corsOrigin: "*" }).json()) as Record<string, any>;

/** The pot's route now, after ingesting the chain, with the checks every step shares. */
export async function served(
  k: Keeper,
  w: Parameters<typeof readPot>[0],
  pot: string,
  phase: "open" | "in_review" | "closed",
) {
  const store = await indexedOn(k);
  const body = await getFrom(store, `/api/v1/pots/${pot}`);
  expect(body).toMatchObject({ pot, complete: true, phase });
  if (phase === "open") expect(body.review_ends_at).toBeNull();
  else if (phase === "in_review") expect(body.review_ends_at).toBe(String(readPot(w, pot as never).review_ends_at));
  return body;
}

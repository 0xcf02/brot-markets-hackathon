/**
 * Purpose: a kind 19 opening as the indexer's fake chain lands it with its creating instruction (Sprint 48's
 *          cake-content.test.ts, moved here in Sprint 49 so the list items' tests share it): the `CakeCreated` carrying
 *          the question's true content hash, the kind 19 `CampaignOpened` and, as the transaction's top-level
 *          instruction, the `cake_create` that signed the content (the Codama client's encoding), so the ingest keeps
 *          it in `cake_contents`; `tamper` flips `order_desc` in the kept bytes (they no longer rebuild the hash) and
 *          `kept: false` lands the events with no instruction. Then the Cake's life to its close and release, the two
 *          questions the tests ask (a duel of two prices, an over/under on stake pools) and the store and route helpers.
 * Version: 0.1.0
 * Sprint:  49 (lane qs; from Sprint 48's test)
 */
import { getAddressEncoder, getBase58Decoder, type Address } from "@solana/kit";
import {
  cakeContentHash,
  expandedContent,
  Format,
  SettleMode,
  storedSubjects,
  SubjectSource,
  type CakeQuestion,
  type RpcTransaction,
} from "@brot/sdk/read";

import { getCakeCreateInstructionDataEncoder } from "../../../packages/sdk/src/idl/generated/instructions";
import { handle } from "../src/api/routes";
import { openStore } from "../src/db/store";
import { createIngest } from "../src/ingest";
import * as K from "./cake-chain";
import { ADDR, closed, finalized, noLive, scripted, txOf } from "./fake-chain";

/** The kind 19 campaign, another kind's campaign and the Cake. */
export const [C, C0, CAKE] = [ADDR(2), ADDR(4), ADDR(5)];
export const [POOL_A, POOL_B] = [ADDR(6), ADDR(7)] as Address[];
const ZERO = "11111111111111111111111111111111" as Address;

/** `sig` and `slot` name the transaction (a reused address's second opening needs its own). */
export type Born = { tamper?: boolean; flags?: number; kept?: boolean; sig?: string; slot?: number };

/** The opening of `q`'s Cake: its `CakeCreated` with the true content hash, and the `cake_create` that made it. */
export function born(q: CakeQuestion, o: Born = {}): RpcTransaction {
  const counts = { format: q.format, subjectCount: q.subjects.length, answerCount: 2 };
  const stored = storedSubjects(q, "devnet");
  const key = (i: number) =>
    q.subjects[i]!.pool ? new Uint8Array(getAddressEncoder().encode(q.subjects[i]!.pool!)) : stored[i]!.feedId;
  const event = K.cakeCreated(CAKE, C, {
    ...{ format: q.format, deadlineAt: q.deadlineAt, flags: o.flags ?? 0 },
    contentHash: cakeContentHash(counts, expandedContent(q, K.OPENS), stored),
    subjects: q.subjects.map((s, i) => ({ source: s.source, key: key(i) })),
  });
  const data = getCakeCreateInstructionDataEncoder().encode({
    ...counts,
    content: {
      ...{ deadlineAt: q.deadlineAt, epochStart: q.epochStart ?? 0n, epochEnd: q.epochEnd ?? 0n, currency: 0 },
      ...{ orderDesc: (q.orderDesc ?? false) !== (o.tamper ?? false), line: q.line ?? 0n, minGap: 0n, mint: ZERO },
      ruleHash: new Uint8Array(32),
    },
    subjects: Array.from({ length: 10 }, (_, i) => {
      const s = q.subjects[i];
      return { source: s?.source ?? 0, field: 0, group: s?.group ?? 0, direction: 0, feedIndex: s?.feedIndex ?? 0 };
    }),
    operators: [ZERO, ZERO],
  });
  const tx = K.txWith(o.sig ?? "a", o.slot ?? 10, [event, K.openedCake(C, CAKE)], [CAKE, C]);
  if (o.kept === false) return tx;
  const instructions = [{ programIdIndex: 1, accounts: [], data: getBase58Decoder().decode(data) }];
  return { ...tx, transaction: { ...tx.transaction, message: { ...tx.transaction.message, instructions } } } as never;
}

/** A Cake's life to its close and release, after `first`. */
export const toTheClose = (first: RpcTransaction) => [
  first,
  K.txWith("b", 11, [K.cakeResolved(CAKE, C, 1n, 1), K.resolvedCake(C, 1n, 1)], [CAKE, C]),
  txOf("c", 12, [finalized(C, 2n, SettleMode.Refund), closed(C, 3n)]),
  K.txWith("d", 13, [K.cakeReleased(CAKE)], [CAKE]),
];

export async function indexed(txs: RpcTransaction[]) {
  const store = openStore(":memory:");
  await createIngest(scripted({ txs }).rpc, store, { readLive: noLive }).refresh();
  return store;
}

export const get = async (store: ReturnType<typeof openStore>, path: string) =>
  (await handle(store, new Request(`http://127.0.0.1:4201${path}`), { corsOrigin: "*" }).json()) as Record<string, any>;

/** A duel of two prices: group 0 against group 1, YES on group 1 (`order_desc`). */
export const duel: CakeQuestion = {
  format: Format.Duel,
  subjects: [
    { source: SubjectSource.PythPrice, group: 0, feedIndex: 0 },
    { source: SubjectSource.PythPrice, group: 1, feedIndex: 1 },
  ],
  deadlineAt: K.DEADLINE,
  orderDesc: true,
};
/** An over/under on `pools` (their yield or their summed size) against `line`, from epoch 700 to 702. */
export const f2 = (source: SubjectSource, pools: Address[], line: bigint): CakeQuestion => ({
  format: Format.OverUnder,
  subjects: pools.map((pool) => ({ source, group: 0, pool })),
  deadlineAt: K.DEADLINE,
  ...{ epochStart: 700n, epochEnd: 702n, line },
});

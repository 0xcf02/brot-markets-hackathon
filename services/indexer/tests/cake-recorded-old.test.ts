/**
 * Purpose: `CakeRecorded` has TWO valid lengths (Sprint 51; lane qp's review): 447 payload bytes before the book (no
 *          `book_closes_at`) and 455 after it. The services read both, never drop or halt on either: the older one is
 *          stored and served with a book close of none (`null` on a race's view), its pot is one complete record with no gap
 *          and no alert, and any other length is still an unknown event, skipped and alerted. Tested on a 447-byte fixture:
 *          the 455-byte event of the fake chain with its last 8 bytes cut. Deploy order: a service that carries this must be
 *          live before a program that emits 455 bytes. No cluster.
 * Version: 0.1.0
 * Sprint:  51 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { getBase58Decoder, getBase58Encoder } from "@solana/kit";
import { Direction, EVENTS, Format, SubjectSource, type PotAsk, type RpcTransaction } from "@brot/sdk/read";

import { readEvents } from "../../keeper/src/unknown-events";
import { get, indexed } from "./cake-born";
import * as P from "./pot-chain";
import { CAKE, life } from "./pot-life";

const RECORDED = EVENTS.find((e) => e.name === "CakeRecorded")!;
const NEW_LEN = 2 + RECORDED.decoder.fixedSize;

/** `tx` with every `CakeRecorded` cut to its older 447-byte payload (`by` bytes shorter: 48 is the older event). */
function older(tx: RpcTransaction, by = 48): RpcTransaction {
  const groups = (tx.meta?.innerInstructions ?? []).map((g) => ({
    ...g,
    instructions: g.instructions.map((ix) => {
      const data = (ix as { data?: unknown }).data;
      if (typeof data !== "string") return ix;
      const bytes = new Uint8Array(getBase58Encoder().encode(data));
      if (bytes.length !== NEW_LEN || bytes[1] !== RECORDED.discriminator) return ix;
      return { ...ix, data: getBase58Decoder().decode(bytes.subarray(0, bytes.length - by)) };
    }),
  }));
  return { ...tx, meta: { ...tx.meta!, innerInstructions: groups } } as RpcTransaction;
}

describe("the older CakeRecorded (447 bytes)", () => {
  test("is stored and served: the pot is one complete record, its records as with the longer event, no skipped event", async () => {
    const fresh = await indexed(life());
    const store = await indexed(life().map((tx) => older(tx)));
    const [a, b] = [await get(fresh, `/api/v1/pots/${P.POT}`), await get(store, `/api/v1/pots/${P.POT}`)];
    expect(b.complete).toBe(true);
    expect(b.records).toEqual(a.records);
    expect(b.phase).toBe("closed");
    expect(store.db.query("SELECT count(*) AS n FROM events WHERE name = 'CakeRecorded'").get()).toEqual({ n: 2 }); // the baselines' and the measures' records
    expect((store.db.query("SELECT count(*) AS n FROM skipped_events").get() as { n: number }).n).toBe(0);
    const stored = store.db.query("SELECT data FROM events WHERE name = 'CakeRecorded' LIMIT 1").get() as {
      data: string;
    };
    expect(JSON.parse(stored.data).bookClosesAt).toBeNull(); // none (the SDK's own null), never a guessed hour
  });

  test("a race's view says the book's close is none when the last record is the older one, and the longer one's when it is not", async () => {
    const ask: PotAsk = {
      ...{ format: Format.Race, answerCount: 3, deadlineAt: P.DEADLINE },
      subjects: [
        { source: SubjectSource.PythPrice, feedIndex: 3, field: 0, direction: Direction.Above },
        { source: SubjectSource.PythPrice, feedIndex: 0, field: 0, direction: Direction.Above },
      ],
      values: [8_000n, 70_000n],
    };
    const touch = P.landed(
      "b",
      11,
      [P.recorded(CAKE, 1n, 3, [{ i: 0, value: 8_100n, time: P.OPENS + 600n }], { infoAt: P.OPENS + 600n })],
      [P.POT, CAKE],
    );
    const route = async (txs: RpcTransaction[]) =>
      get(await indexed([P.opening(ask, CAKE), ...txs]), `/api/v1/pots/${P.POT}`);
    expect((await route([older(touch)])).view).toMatchObject({
      book_closes_at: null,
      first_touch_minute: String(P.OPENS + 600n),
    });
    expect((await route([touch])).view.book_closes_at).toBe(String(P.DEADLINE + 3_600n));
  });

  test("readEvents reads either length as an event; any other length is unknown and named, never read", () => {
    const tx = life()[5]!; // a transaction with a CakeRecorded
    for (const t of [tx, older(tx)]) {
      const read = readEvents(t, "devnet");
      expect([read.events.map((e) => e.name), read.unknown, read.undecodable]).toEqual([["CakeRecorded"], [], []]);
    }
    expect(
      (readEvents(older(tx), "devnet").events[0]!.data as { bookClosesAt: bigint | null }).bookClosesAt,
    ).toBeNull();
    const odd = readEvents(older(tx, 4), "devnet"); // 451 bytes: neither length
    expect([odd.events, odd.unknown.map((u) => [u.discriminator, u.length, u.why])]).toEqual([
      [],
      [[RECORDED.discriminator, NEW_LEN - 4, "not-decoded"]],
    ]);
  });
});

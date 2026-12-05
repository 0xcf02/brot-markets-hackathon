/**
 * Purpose: the wallet's transaction reads the pots' surfaces share (Sprint 51's fix round, the diff audit's L4 and L5): `eventsIn` hands
 *          every caller its own copy of a transaction's events (never one shared array a caller could sort or push into), believes a
 *          read that held no event only for a minute (it was made at `confirmed`), and reads a landed transaction once per client;
 *          `readOnce` shares one read between two surfaces without sharing its fate: when the first caller's client is cut, the second
 *          reads again with its own. Needs no binary.
 *          Filter: `bun test tests/ -t "the shared transaction reads"`.
 * Version: 0.1.0
 * Sprint:  51 (lane qw, the fix round)
 */
import { describe, expect, test } from "bun:test";
import { address, getBase58Decoder } from "@solana/kit";

import * as R from "@brot/sdk/read";

import { getCakeRecordedEncoder } from "../../packages/sdk/src/idl/generated/types/cakeRecorded";
import { EMPTY_FOR_MS, eventsIn } from "../../app/features/my-entries/events-in";
import { EMPTY_HISTORY } from "../../app/features/my-entries/history";
import { readOnce } from "../../app/features/my-entries/kept-history";

const SIG = "5P61NhoQTFuP7LjiRLWgYqM9o4HyNw4DezipedZF2XMhta2htXvsG2hLs2zrqgVtqw5Ss4Bxn8jsXNwVauZp89wh";
const WALLET = address("7AviUf9nL62mcxNbQGKm4nKDQnPjswo6c5MX4D57HmyE");

const recorded = (): Uint8Array =>
  Uint8Array.from(
    getCakeRecordedEncoder().encode({
      cake: WALLET,
      owner: WALLET,
      seq: 1n,
      what: 3,
      subjects: 1,
      recorded: 1,
      values: Array.from({ length: 10 }, () => 0n),
      slots: Array.from({ length: 10 }, () => 0n),
      times: Array.from({ length: 10 }, () => 0n),
      exponents: Array.from({ length: 10 }, () => -8),
      infoAt: 0n,
      bookClosesAt: 0n,
      dataHash: new Uint8Array(32),
      crossingSlot: 0n,
    }),
  );

/** A client whose `getTransaction` answers `events` (as inner instructions of this program) and counts its calls. */
function client(events: Uint8Array[]) {
  const state = { calls: 0 };
  const tx = {
    slot: 5n,
    blockTime: 9n,
    transaction: { signatures: [SIG], message: { accountKeys: [R.PROGRAM_ID, R.EVENT_AUTHORITY] } },
    meta: {
      err: null,
      innerInstructions: events.length
        ? [
            {
              index: 0,
              instructions: events.map((d) => ({
                programIdIndex: 0,
                accounts: [1],
                data: getBase58Decoder().decode(Uint8Array.from([R.EVENT_IX_TAG, 50, ...d])),
              })),
            },
          ]
        : [],
    },
  };
  const rpc = {
    getTransaction: () => ({
      send: async () => {
        state.calls += 1;
        return tx;
      },
    }),
  } as unknown as R.SolanaRpc;
  return { rpc, state };
}

describe("the shared transaction reads", () => {
  test("eventsIn: a landed transaction is read once per client, and each caller gets a copy of its own", async () => {
    const { rpc, state } = client([recorded()]);
    const first = (await eventsIn(rpc, SIG))!;
    const second = (await eventsIn(rpc, SIG))!;
    expect([first.length, second.length, state.calls]).toEqual([1, 1, 1]);
    expect(first).not.toBe(second);
    // A caller that empties or sorts what it was given cannot corrupt the next read.
    for (const mine of [first, second]) {
      mine.push(mine[0]!);
      mine.length = 0;
    }
    expect((await eventsIn(rpc, SIG))!).toHaveLength(1);
    // Another client reads again: a cache is never shared across clients (wallets).
    const other = client([recorded()]);
    await eventsIn(other.rpc, SIG);
    expect(other.state.calls).toBe(1);
  });

  test("eventsIn: a read with no event is believed for a minute, not for good", async () => {
    const { rpc, state } = client([]);
    expect(await eventsIn(rpc, SIG, 0)).toEqual([]);
    expect(await eventsIn(rpc, SIG, EMPTY_FOR_MS - 1)).toEqual([]);
    expect(state.calls).toBe(1);
    expect(await eventsIn(rpc, SIG, EMPTY_FOR_MS + 1)).toEqual([]);
    expect(state.calls).toBe(2);
  });

  test("readOnce: two surfaces share one read, and the second is not failed by the first's cut client", async () => {
    const rpcOf = (ok: boolean, log: string[]) =>
      ({
        getSignaturesForAddress: () => ({
          send: async () => {
            log.push(ok ? "ok" : "cut");
            await new Promise((r) => setTimeout(r, 10));
            if (!ok) throw new Error("the signal was aborted");
            return [];
          },
        }),
        getTransaction: () => ({ send: async () => null }),
      }) as unknown as R.SolanaRpc;
    const log: string[] = [];
    const first = readOnce(rpcOf(false, log), WALLET, EMPTY_HISTORY, { newest: true });
    const second = readOnce(rpcOf(true, log), WALLET, EMPTY_HISTORY, { newest: true });
    const [a, b] = await Promise.allSettled([first, second]);
    expect(a.status).toBe("rejected");
    expect(b.status).toBe("fulfilled");
    // The cut read was made once, and the second caller read again with its own client.
    expect(log.filter((x) => x === "cut")).toHaveLength(1);
    expect(log).toContain("ok");
  });
});

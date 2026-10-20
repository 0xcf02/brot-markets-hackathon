/**
 * Purpose: the patient client of "My entries" and "My campaigns" (app/features/my-entries/patient-rpc.ts): a 429 waits
 *          and goes out again, each wait longer; any other error fails at once; the fifth 429 fails; an abort ends a
 *          wait at once; the read's signal reaches every request. Then a creator's whole read, as the page makes it
 *          (history, accounts, the shares paid at close, the rows), on a LiteSVM cycle through an RPC that refuses every
 *          request once with a 429: each kind of read waits and goes out again, and the rows are those of an RPC that
 *          refuses none.
 *          Filter: `bun test tests/ -t "patient rpc"`.
 * Version: 0.1.0
 * Sprint:  the creator's page (after Sprint 19's creation box)
 */
import { afterEach, describe, expect, test } from "bun:test";
import {
  createDefaultRpcTransport,
  createSolanaRpcFromTransport,
  SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR,
  SolanaError,
  type RpcTransport,
} from "@solana/kit";

import { Side, type SolanaRpc } from "@brot/sdk/read";

import { creatorView } from "../../app/features/my-campaigns/model";
import { sharesPaidAtClose } from "../../app/features/my-entries/close-share";
import { readWalletHistory } from "../../app/features/my-entries/history";
import { loadMyEntries } from "../../app/features/my-entries/load";
import { myEntries } from "../../app/features/my-entries/model";
import { patient, sleep, WAITS_MS, type Sleep } from "../../app/features/my-entries/patient-rpc";
import { openingWorld } from "../brot/opening";
import { runCycle, type Cycle } from "./cycle-run";

const SOL = 1_000_000_000n;
const refused = (statusCode: number) =>
  new SolanaError(SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR, { headers: new Headers(), message: "", statusCode });

/** A transport that gives `answers` in order (an Error is thrown), and records what it was sent. */
function scripted(answers: unknown[]) {
  const sent: Parameters<RpcTransport>[0][] = [];
  const transport = (async (config: Parameters<RpcTransport>[0]) => {
    sent.push(config);
    const next = answers.shift();
    if (next instanceof Error) throw next;
    return next;
  }) as RpcTransport;
  return { transport, sent };
}

function recording() {
  const waits: number[] = [];
  const record: Sleep = async (ms) => void waits.push(ms);
  return { waits, record };
}

const REQUEST = { payload: { jsonrpc: "2.0", id: 1, method: "getSlot", params: [] } };
const middle = () => 0.5; // no jitter: each wait is WAITS_MS exactly

describe("patient rpc", () => {
  test("a 429 waits and goes out again, each wait longer", async () => {
    const { transport, sent } = scripted([refused(429), refused(429), { result: 7 }]);
    const { waits, record } = recording();
    expect(await patient(transport, { sleep: record, random: middle })<{ result: number }>(REQUEST)).toEqual({
      result: 7,
    });
    expect(sent).toHaveLength(3);
    expect(waits).toEqual([1_000, 2_000]);
  });

  test("any other error fails at once, without a wait", async () => {
    const { transport, sent } = scripted([refused(503), { result: 7 }]);
    const { waits, record } = recording();
    await expect(patient(transport, { sleep: record })(REQUEST)).rejects.toMatchObject({
      context: { statusCode: 503 },
    });
    expect(sent).toHaveLength(1);
    expect(waits).toEqual([]);
  });

  test("the fifth 429 fails, after every wait", async () => {
    const { transport, sent } = scripted(Array.from({ length: 6 }, () => refused(429)));
    const { waits, record } = recording();
    await expect(patient(transport, { sleep: record, random: middle })(REQUEST)).rejects.toMatchObject({
      context: { statusCode: 429 },
    });
    expect(sent).toHaveLength(WAITS_MS.length + 1);
    expect(waits).toEqual([...WAITS_MS]);
  });

  test("the waits vary by a quarter either way, so parallel reads do not come back together", async () => {
    for (const [random, factor] of [
      [0, 0.75],
      [1, 1.25],
    ] as const) {
      const { transport } = scripted([refused(429), { result: 7 }]);
      const { waits, record } = recording();
      await patient(transport, { sleep: record, random: () => random })(REQUEST);
      expect(waits).toEqual([1_000 * factor]);
    }
  });

  test("the read's signal reaches every request, and an abort ends a wait at once", async () => {
    const stop = new AbortController();
    const { transport, sent } = scripted([refused(429), { result: 7 }]);
    const pending = patient(transport, { signal: stop.signal })(REQUEST);
    stop.abort(new Error("another wallet"));
    await expect(pending).rejects.toThrow("another wallet");
    expect(sent).toHaveLength(1);
    expect(sent[0].signal).toBe(stop.signal);
    await expect(sleep(60_000, stop.signal)).rejects.toThrow("another wallet");
  });
});

let run: Cycle | null = null;
afterEach(() => run?.chain.close());

/** The page's read of `wallet` (use-my-entries.ts), from the history to the rows. */
async function readAll(rpc: SolanaRpc, wallet: string, campaigns: string[]) {
  const history = await readWalletHistory(rpc, wallet);
  const data = await loadMyEntries(rpc, wallet, campaigns);
  const paid = await sharesPaidAtClose(rpc, wallet, history.events);
  return { history, summary: myEntries(wallet, data, history.events, paid) };
}

describe("patient rpc through a cycle", () => {
  test("a creator's whole read through an RPC that refuses every request once gives the same rows", async () => {
    const w = await openingWorld();
    run = await runCycle(
      w,
      ([ana, bruno]) => [
        { who: ana, side: Side.Yes, amount: SOL / 2n },
        { who: bruno, side: Side.No, amount: (3n * SOL) / 10n },
      ],
      { how: "no", stopAt: "settling" },
    );
    const plain = createSolanaRpcFromTransport(createDefaultRpcTransport({ url: run.chain.url }));
    const real = createDefaultRpcTransport({ url: run.chain.url });
    // Each request is refused the first time it goes out (a retry sends the same payload, with the same id).
    const refusedOnce = new Set<unknown>();
    const methods = new Set<string>();
    const flaky = (async (config: Parameters<RpcTransport>[0]) => {
      const { id, method } = config.payload as { id: unknown; method: string };
      if (!refusedOnce.has(id)) {
        refusedOnce.add(id);
        methods.add(method);
        throw refused(429);
      }
      return real(config);
    }) as RpcTransport;
    const { waits, record } = recording();
    const patientOne = createSolanaRpcFromTransport(patient(flaky, { sleep: record }));

    const expected = await readAll(plain, w.creator.address, [run.campaign]);
    const got = await readAll(patientOne, w.creator.address, [run.campaign]);
    expect([...methods].sort()).toEqual([
      "getAccountInfo",
      "getMultipleAccounts",
      "getSignaturesForAddress",
      "getTransaction",
    ]);
    expect(waits).toHaveLength(refusedOnce.size);
    expect(got.history.unread).toEqual([]);
    expect(got.summary).toEqual(expected.summary);
    expect(creatorView(got.summary).shareWaiting).toBeGreaterThan(0n);
  });
});

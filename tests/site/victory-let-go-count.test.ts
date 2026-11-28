/**
 * Purpose: after the last surface lets go of the wallet's look, NO new request goes out (Sprint 53's fix round, red team L1, differential L6,
 *          privacy L2). Counted through the REAL reader (`patientRpc` over the kit's transport) with `fetch` replaced by a counter, so
 *          nothing leaves this process: a hand-made reader (the first round's test) saw the abort event and never saw a request.
 *          The red team's run on the first round's code: 16 of a page's 20 `getTransaction` still went out, also under a 429, also
 *          for the closed pot page's box; the control (a reader nobody let go of) still reads all twenty.
 * Version: 0.1.0
 * Sprint:  53 (lane qw, fix round)
 */
import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { patientRpc, readsStopWith, stopped } from "../../app/features/my-entries/patient-rpc";
import { findWins } from "../../app/features/victory/find-wins";
import { findPotWins, paidPots, type PotPaid } from "../../app/features/victory/pot-wins";
import { sharedPotLookup } from "../../app/features/victory/pot-win-lists";
import { forgetLook, holdLook, listedFor, readerFor } from "../../app/features/victory/wallet-look";
import { ADDR } from "./pot-list-fixtures";

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
/** A made-up 64-byte signature in base58: nothing is looked up anywhere. */
function signature(seed: number): string {
  let n = 0n;
  for (let i = 0; i < 64; i++) n = (n << 8n) | BigInt((seed * 31 + i * 7 + 1) & 255 || 1);
  let out = "";
  while (n > 0n) {
    out = ALPHABET[Number(n % 58n)] + out;
    n /= 58n;
  }
  return out;
}
const SIGNATURES = Array.from({ length: 20 }, (_, i) => signature(i + 1));

type Sent = { method: string; afterLetGo: boolean; aborted: boolean };

/** `fetch` replaced: counts every request; a getTransaction answers `null` after `delayMs`, or a 429 when `refuse`. */
function fakeNetwork(opts: { delayMs: number; refuse?: boolean }) {
  const sent: Sent[] = [];
  const state = { letGo: false };
  const real = globalThis.fetch;
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { id: unknown; method: string };
    const row: Sent = { method: body.method, afterLetGo: state.letGo, aborted: false };
    sent.push(row);
    const answer = (result: unknown, status = 200) =>
      new Response(JSON.stringify({ jsonrpc: "2.0", id: body.id, result }), {
        status,
        headers: { "content-type": "application/json" },
      });
    if (body.method === "getSignaturesForAddress")
      return answer(SIGNATURES.map((s, i) => ({ signature: s, err: null, slot: 100 + i, memo: null, blockTime: 1 })));
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(resolve, opts.delayMs);
      init?.signal?.addEventListener("abort", () => {
        clearTimeout(timer);
        row.aborted = true;
        reject(new DOMException("aborted", "AbortError"));
      });
    });
    return opts.refuse ? answer(null, 429) : answer(null);
  }) as typeof fetch;
  return { sent, state, restore: () => void (globalThis.fetch = real) };
}

const until = async (ok: () => boolean) => {
  for (let i = 0; i < 400 && !ok(); i++) await new Promise((r) => setTimeout(r, 5));
};
const make = (signal: AbortSignal) => patientRpc("http://rpc.invalid.test/", signal);
const asked = (net: ReturnType<typeof fakeNetwork>) => net.sent.filter((s) => s.method === "getTransaction");

let net: ReturnType<typeof fakeNetwork> | null = null;
afterEach(() => {
  net?.restore();
  net = null;
  forgetLook();
});

describe("after the last surface lets go, no new request goes out", () => {
  test("the site-wide look: the four transactions under way are aborted and none of the other sixteen is asked", async () => {
    net = fakeNetwork({ delayMs: 40 });
    const letGo = holdLook(ADDR, make);
    const look = findWins(readerFor(ADDR), ADDR, async () => null, listedFor(ADDR));
    await until(() => asked(net!).length === 4);
    net.state.letGo = true;
    letGo();
    const result = await look;
    expect(asked(net).filter((s) => !s.afterLetGo && s.aborted)).toHaveLength(4);
    expect(net.sent.filter((s) => s.afterLetGo)).toHaveLength(0);
    expect(asked(net)).toHaveLength(4);
    expect(result.complete).toBe(false);
  });

  test("the closed pot page's box (paidPots), let go the same way: none of the other sixteen, all of them counted as unread", async () => {
    net = fakeNetwork({ delayMs: 40 });
    const letGo = holdLook(ADDR, make);
    const read = paidPots(readerFor(ADDR), ADDR, listedFor(ADDR));
    await until(() => asked(net!).length === 4);
    net.state.letGo = true;
    letGo();
    const got = await read;
    expect(net.sent.filter((s) => s.afterLetGo)).toHaveLength(0);
    expect(got.missed).toBe(20);
  });

  test("under a 429: no request after the let-go, and no wait of a second is slept", async () => {
    net = fakeNetwork({ delayMs: 5, refuse: true });
    const letGo = holdLook(ADDR, make);
    const look = findWins(readerFor(ADDR), ADDR, async () => null, listedFor(ADDR));
    await until(() => asked(net!).length >= 1);
    net.state.letGo = true;
    letGo();
    const started = Date.now();
    await look;
    expect(net.sent.filter((s) => s.afterLetGo)).toHaveLength(0);
    expect(Date.now() - started).toBeLessThan(900);
  });

  test("the reader itself sends nothing on a signal that is already aborted, whoever asks", async () => {
    net = fakeNetwork({ delayMs: 1 });
    const stop = new AbortController();
    const rpc = patientRpc("http://rpc.invalid.test/", stop.signal);
    stop.abort();
    expect(stopped(rpc)).toBe(true);
    await expect(rpc.getSignaturesForAddress(ADDR as never, { limit: 20 }).send()).rejects.toBeDefined();
    expect(net.sent).toHaveLength(0);
  });

  test("the control: a reader nobody let go of still reads all twenty", async () => {
    net = fakeNetwork({ delayMs: 1 });
    const letGo = holdLook(ADDR, make);
    const got = await paidPots(readerFor(ADDR), ADDR, listedFor(ADDR));
    // All twenty are asked; the fake answers `null` (not readable now), so all twenty count as unread.
    expect(asked(net)).toHaveLength(20);
    expect(got.missed).toBe(20);
    expect(stopped(readerFor(ADDR))).toBe(false);
    letGo();
  });
});

describe("the public lists after the let-go (differential L6)", () => {
  const entry = (pot: string): PotPaid =>
    ({
      pot,
      slot: 100n,
      blockTime: 1,
      answer: 0,
      back: 1n,
      net: 1n,
      key: { signature: "s", ix: 0, inner: 0 },
    }) as never;

  test("no list page is asked once the look is let go of", async () => {
    let gone = false;
    let pages = 0;
    const api = {
      listPots: async () => {
        pages += 1;
        gone = true; // the wallet leaves while the first page is on its way
        return Array.from({ length: 50 }, (_, i) => ({ pot: `P${i}` })) as never;
      },
    };
    const found = await sharedPotLookup(api as never, () => gone)(entry("absent"));
    expect(found).toBeNull();
    expect(pages).toBe(1);
  });

  test("a look walks no further entry once let go of, and says it was not whole", async () => {
    let gone = false;
    const asked: string[] = [];
    const lookup = async (e: PotPaid) => {
      asked.push(e.pot);
      gone = true;
      return null;
    };
    const look = await findPotWins(
      { paid: [entry("a"), entry("b"), entry("c")], missed: 0 },
      ADDR,
      lookup as never,
      () => true,
      () => gone,
    );
    expect(asked).toEqual(["a"]);
    expect(look.complete).toBe(false);
  });

  test("a reader tied to a signal is stopped with it; one without a signal never is", () => {
    const stop = new AbortController();
    const tied = readsStopWith({}, stop.signal);
    const loose = readsStopWith({}, undefined);
    expect(stopped(tied)).toBe(false);
    stop.abort();
    expect(stopped(tied)).toBe(true);
    expect(stopped(loose)).toBe(false);
  });
});

describe("the pot page's box forgets the wallet's win screen with the wallet (privacy L2)", () => {
  test("its effect's cleanup clears the state before it lets go", () => {
    const source = readFileSync(new URL("../../app/features/victory/pot-win-box.tsx", import.meta.url), "utf8");
    expect(source).toMatch(/return \(\) => \{\s*live = false;[\s\S]*?setFound\(null\);[\s\S]*?letGo\(\);/);
  });
});

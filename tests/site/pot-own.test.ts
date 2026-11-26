/**
 * Purpose: a wallet's own pot rows with the wallet nowhere in a URL (Sprint 51; the privacy review's M2, option (a), approved
 *          2026-11-26): the rows are built in the browser from the wallet-free lists, the wallet's `PotEntry` accounts over RPC and
 *          its own `PotEntrySettled` events (`ownPotRows`: one row per opening, an entry still on chain with what it put in, a
 *          settled one with what it was paid less what it netted, a settled event placed in the opening that closed first at or
 *          after it, a hedge never a win, a demonstration never on My wins); and what a visit reads (`readOwnPots`: the lists
 *          page by page up to a bound, the closed list only while a settled event of a pot that is gone has no opening, one
 *          `getMultipleAccounts` per 100 entry addresses, the clock), with every request recorded: no URL the site asks for these
 *          surfaces carries the wallet, in a path or in a query (the real client, `createPotApi`, with a recording fetch).
 *          Needs no binary. Filter: `bun test tests/ -t "a wallet's own pot rows"`.
 * Version: 0.1.0
 * Sprint:  51 (lane qw)
 */
import { describe, expect, test } from "bun:test";
import { address } from "@solana/kit";

import * as R from "@brot/sdk/read";
import { PotSummarySchema, type PotSummary } from "@brot/sdk/schemas";

import { getPotEntryEncoder } from "../../packages/sdk/src/idl/generated/accounts/potEntry";
import { createPotApi } from "../../app/lib/api-pots";
import { onWinSurface, rowCardOf, walletWon } from "../../app/features/pot/list-model";
import { CLOSED_PAGES_MAX, OPEN_PAGES_MAX, readOwnPots } from "../../app/features/pot/own-reads";
import { ownPotRows } from "../../app/features/pot/own-pots";
import { sampleBytes } from "../brot/idl";
import { ADDR, OTHER, summary } from "./pot-list-fixtures";

const WALLET = "5Rx8o5c5frxqF17mZwvTFg36ZcW5xU12ePojqDbj9n8o";
const pot = (more: Record<string, unknown> = {}): PotSummary => PotSummarySchema.parse(summary(more));
const entry = (potAddress: string, answer: number, amount: bigint, turbo = 0n): R.PotEntry => {
  const bytes = sampleBytes("PotEntry");
  bytes.set([R.ACCOUNT_TAG.potEntry, R.LAYOUT_VERSION.potEntry], 0);
  const base = R.decodePotEntry({ owner: R.PROGRAM_ID, data: bytes });
  return { ...base, pot: address(potAddress), baker: address(WALLET), answer, amount, turbo, joinCount: 2 };
};
const settled = (
  potAddress: string,
  answer: number,
  paid: bigint,
  net: bigint,
  slot: bigint,
  // After the fixture pot's entries closed (1,800,500,000): a settlement of the opening on chain.
  blockTime: bigint | null = 1_800_700_000n,
) =>
  ({
    name: "PotEntrySettled",
    slot,
    blockTime,
    key: { ixIndex: 0, innerIndex: 0 },
    data: {
      pot: potAddress,
      seq: 1n,
      baker: WALLET,
      answer,
      paid,
      turboPaid: 0n,
      net,
      voucherToFee: 0n,
      oneSidedFee: 0n,
    },
  }) as unknown as R.DecodedEvent;

describe("a wallet's own pot rows", () => {
  test("an entry still on chain is a row with what it put in, not paid yet", () => {
    const open = pot({ phase: "open" });
    const rows = ownPotRows({
      open: [open],
      closed: [],
      entries: new Map([[ADDR, [entry(ADDR, 0, 1_000_000_000n, 50_000_000n), entry(ADDR, 2, 2_000_000_000n)]]]),
      events: [],
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      pot: ADDR,
      opening: 1,
      phase: "open",
      settled: false,
      put_in: "3050000000",
      received: "0",
      net: null,
    });
    expect(rows[0]!.answers.map((a) => [a.answer, a.amount, a.turbo, a.paid])).toEqual([
      [0, "1000000000", "50000000", null],
      [2, "2000000000", "0", null],
    ]);
    expect(rowCardOf(rows[0]!, 1_800_000_100n)).toMatchObject({ state: "Open", link: `/p/${ADDR}` });
    // The pot's own entry close and review end are the row's: a row after the close reads "Entries closed".
    expect(rowCardOf(rows[0]!, 1_800_500_000n).state).toBe("Closed");
  });

  test("a settled entry puts in what it was paid less what it netted; a closed pot is placed by its close", () => {
    const first = pot({ phase: "closed", opening: 1, settle_mode: "Split", winners: [2], closed_slot: "100" });
    const second = pot({ phase: "closed", opening: 2, settle_mode: "Split", winners: [0], closed_slot: "900" });
    const rows = ownPotRows({
      open: [],
      closed: [second, first],
      entries: new Map(),
      events: [settled(ADDR, 2, 2_890_000_000n, 890_000_000n, 90n), settled(ADDR, 1, 0n, -500_000_000n, 880n)],
    });
    // Slot 90 is before opening 1 closed (slot 100); slot 880 is after it and before opening 2 closed (slot 900).
    const byOpening = new Map(rows.map((r) => [r.opening, r]));
    expect(byOpening.get(1)).toMatchObject({
      settled: true,
      put_in: "2000000000",
      received: "2890000000",
      net: "890000000",
    });
    expect(byOpening.get(2)).toMatchObject({ settled: true, put_in: "500000000", received: "0", net: "-500000000" });
    expect(walletWon(byOpening.get(1)!)).toBe(true);
    expect(walletWon(byOpening.get(2)!)).toBe(false);
    expect(byOpening.get(1)!.answers[0]).toMatchObject({
      answer: 2,
      amount: "2000000000",
      paid: "2890000000",
      net: "890000000",
    });
    expect(rowCardOf(byOpening.get(1)!, 1n)).toMatchObject({ state: "Paid", link: `/p/${ADDR}?opening=1` });
  });

  test("a hedge never wins, a demonstration and a pot the route cannot tell about are never on My wins", () => {
    const closed = pot({ phase: "closed", settle_mode: "Split", winners: [2], closed_slot: "100" });
    const hedge = ownPotRows({
      open: [],
      closed: [closed],
      entries: new Map(),
      events: [settled(ADDR, 2, 3_000_000_000n, 1_000_000_000n, 90n), settled(ADDR, 1, 0n, -1_000_000_000n, 91n)],
    })[0]!;
    expect([hedge.settled, walletWon(hedge)]).toEqual([true, false]);
    const demo = ownPotRows({
      open: [],
      closed: [pot({ phase: "closed", settle_mode: "Split", winners: [2], closed_slot: "100", house_demo: true })],
      entries: new Map(),
      events: [settled(ADDR, 2, 2n, 1n, 90n)],
    })[0]!;
    expect([walletWon(demo), onWinSurface(demo)]).toEqual([true, false]);
    const unknown = ownPotRows({
      open: [],
      closed: [pot({ phase: "closed", settle_mode: "Split", winners: [2], closed_slot: "100", house_demo: null })],
      entries: new Map(),
      events: [settled(ADDR, 2, 2n, 1n, 90n)],
    })[0]!;
    expect(onWinSurface(unknown)).toBe(false);
  });

  test("a settling pot mixes what is paid and what is not, and a settled event with no opening to belong to is dropped", () => {
    const settling = pot({ phase: "settling", settle_mode: "Split", winners: [2] });
    const rows = ownPotRows({
      open: [settling],
      closed: [],
      entries: new Map([[ADDR, [entry(ADDR, 1, 500_000_000n)]]]),
      events: [settled(ADDR, 2, 2_890_000_000n, 890_000_000n, 90n), settled(OTHER, 0, 1n, 1n, 91n)],
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ settled: false, put_in: "2500000000", received: "2890000000", net: null });
    expect(rows[0]!.answers.map((a) => [a.answer, a.paid])).toEqual([
      [1, null],
      [2, "2890000000"],
    ]);
  });
});

/** A client that answers the lists from `lists` and records every URL it was asked for. */
function recorded(open: PotSummary[], closed: PotSummary[]) {
  const urls: string[] = [];
  const fake = async (url: string) => {
    urls.push(url);
    const q = new URL(url).searchParams;
    const list = q.get("closed") === "true" ? closed : open;
    const from = Number(q.get("offset") ?? 0);
    return new Response(JSON.stringify({ items: list.slice(from, from + Number(q.get("limit") ?? 100)) }), {
      status: 200,
    });
  };
  return { api: createPotApi({ base: "http://api.test", fetch: fake }), urls };
}

/** A client whose Clock and entry accounts answer, counting the calls. */
function chain(entries = new Map<string, Uint8Array>()) {
  const calls: { method: string; count: number }[] = [];
  const clock = new Uint8Array(40);
  new DataView(clock.buffer).setBigInt64(32, 1_800_100_000n, true);
  const b64 = (d: Uint8Array) => [Buffer.from(d).toString("base64"), "base64"];
  const rpc = {
    getAccountInfo: () => ({
      send: async () => {
        calls.push({ method: "clock", count: 1 });
        return { value: { data: b64(clock), owner: "Sysvar1111111111111111111111111111111111111" } };
      },
    }),
    getMultipleAccounts: (keys: string[]) => ({
      send: async () => {
        calls.push({ method: "accounts", count: keys.length });
        return {
          value: keys.map((k) => {
            const d = entries.get(k);
            return d ? { data: b64(d), owner: R.PROGRAM_ID } : null;
          }),
        };
      },
    }),
  } as unknown as R.SolanaRpc;
  return { rpc, calls };
}

describe("what a visit to My entries and My wins reads, and that no request carries the wallet", () => {
  test("a wallet with an entry on chain: the lists and one account call, the wallet in no URL", async () => {
    const open = pot({ phase: "open" });
    const bytes = sampleBytes("PotEntry");
    bytes.set([R.ACCOUNT_TAG.potEntry, R.LAYOUT_VERSION.potEntry], 0);
    const held = new Map([[await R.potEntryAddress(address(ADDR), address(WALLET), 2), bytes]]);
    const { rpc, calls } = chain(held);
    const { api, urls } = recorded([open], []);
    const got = await readOwnPots({ rpc, api, wallet: WALLET, events: [] });
    expect(got.rows).toHaveLength(1);
    expect(got.now).toBe(1_800_100_000n);
    expect(got.cost).toEqual({ openPages: 1, closedPages: 0, accountCalls: 1, clockReads: 1 });
    expect(calls.filter((c) => c.method === "accounts")).toEqual([{ method: "accounts", count: 4 }]);
    expect(urls).toEqual(["http://api.test/api/v1/pots?closed=false&limit=100&offset=0"]);
    for (const url of urls) expect(url).not.toContain(WALLET);
  });

  test("the closed list is read only while a settled event of a pot that is gone has no opening, and no more than its bound", async () => {
    const closed = [pot({ phase: "closed", settle_mode: "Split", winners: [2], closed_slot: "100" })];
    const { rpc } = chain();
    const hit = recorded([], closed);
    const got = await readOwnPots({ rpc, api: hit.api, wallet: WALLET, events: [settled(ADDR, 2, 2n, 1n, 90n)] });
    expect(got.rows).toHaveLength(1);
    expect(got.cost).toMatchObject({ openPages: 1, closedPages: 1, accountCalls: 0 });
    expect(hit.urls).toEqual([
      "http://api.test/api/v1/pots?closed=false&limit=100&offset=0",
      "http://api.test/api/v1/pots?closed=true&limit=100&offset=0",
    ]);
    // A pot that is still on chain needs no closed page: its settled entries belong to it.
    const none = recorded([pot({ phase: "settling", settle_mode: "Split", winners: [2] })], []);
    const kept = await readOwnPots({ rpc, api: none.api, wallet: WALLET, events: [settled(ADDR, 2, 2n, 1n, 90n)] });
    expect([kept.cost.closedPages, kept.rows.length]).toEqual([0, 1]);
    // An event no closed opening ever matches reads the closed list up to its bound and stops.
    const many = Array.from({ length: 100 * CLOSED_PAGES_MAX + 7 }, (_, i) =>
      pot({ pot: OTHER, phase: "closed", opening: i + 1, closed_slot: String(1_000 + i) }),
    );
    const lost = recorded([], many);
    const out = await readOwnPots({ rpc, api: lost.api, wallet: WALLET, events: [settled(ADDR, 2, 2n, 1n, 90n)] });
    expect([out.cost.closedPages, out.rows.length]).toEqual([CLOSED_PAGES_MAX, 0]);
  });

  test("the open list is read to its bound, and 100 entry addresses go in one account call", async () => {
    const full = Array.from({ length: 100 * OPEN_PAGES_MAX + 20 }, (_, i) =>
      pot({ pot: R.PROGRAM_ID, phase: "open", opening: i + 1 }),
    );
    const { rpc, calls } = chain();
    const { api } = recorded(full, []);
    const got = await readOwnPots({ rpc, api, wallet: WALLET, events: [] });
    expect(got.cost.openPages).toBe(OPEN_PAGES_MAX);
    // 300 pots of four answers: 1,200 addresses, 12 calls of 100; a visit's price is bounded by the pages' bound.
    expect(got.cost.accountCalls).toBe(12);
    expect(calls.filter((c) => c.method === "accounts").every((c) => c.count <= 100)).toBe(true);
  });

  test("no request the site makes for these two surfaces names the wallet: the client has no call that takes one", async () => {
    const { api, urls } = recorded([pot({ phase: "open" })], [pot({ phase: "closed", closed_slot: "100" })]);
    const { rpc } = chain();
    await readOwnPots({ rpc, api, wallet: WALLET, events: [settled(ADDR, 0, 1n, 0n, 90n)] });
    expect(urls.length).toBeGreaterThan(0);
    for (const url of urls) {
      expect(url).not.toContain(WALLET);
      expect(url).not.toContain("wallets");
      expect(url).not.toContain("pot-entries");
    }
    expect(Object.keys(api).sort()).toEqual(["getPot", "getPotWin", "listPots"]);
  });
});

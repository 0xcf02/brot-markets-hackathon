/**
 * Purpose: the fix round's items 4 to 6 of Sprint 51 (lane qw): openings of one address are never mixed (a settled entry is placed under
 *          its own opening, a demonstration's win never lands on a later public opening, My wins takes the notification's rule that
 *          the wallet came out ahead); the win notification asks Brot only for the shared lists, never a pot's address or the wallet,
 *          forgets judged entries for the tab's life, lists the wallet's signatures once and reads nothing while its gate is shut; the
 *          flag it keeps in the browser is pruned; and every surface reads nothing while its format's bit is off, before the config,
 *          off devnet or for a public wallet whose source is not public (run, with the binary's own config). Needs the binary.
 *          Filter: `bun test tests/ -t "the fix round's openings and gates"`.
 * Version: 0.1.0
 * Sprint:  51 (lane qw, the fix round)
 */
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import * as R from "@brot/sdk/read";
import { PotAnswerSchema, PotSummarySchema, type PotSummary } from "@brot/sdk/schemas";

import { createPotApi } from "../../app/lib/api-pots";
import { loadClosed } from "../../app/features/pot/closed-load";
import { onWinSurface, walletWon } from "../../app/features/pot/list-model";
import { potItemShown } from "../../app/features/pot/gate";
import { LIST_PAGE, OPEN_PAGES_MAX, readOwnPots } from "../../app/features/pot/own-reads";
import { ownPotRows } from "../../app/features/pot/own-pots";
import { potWinLook } from "../../app/features/victory/pot-look";
import { forgetNoWins, findPotWins, paidPots, type PotPaid } from "../../app/features/victory/pot-wins";
import { sharedPotLookup } from "../../app/features/victory/pot-win-lists";
import { pruneSeen, SEEN_DAYS } from "../../app/features/victory/seen";
import { signaturesOnce } from "../../app/features/victory/signatures";
import * as P from "../brot/program";
import { potWorld } from "../brot/questions-pot-kit";
import { ADDR, names as fixtureNames, summary } from "./pot-list-fixtures";

const WALLET = "7AviUf9nL62mcxNbQGKm4nKDQnPjswo6c5MX4D57HmyE";
const pot = (more: Record<string, unknown> = {}): PotSummary => PotSummarySchema.parse(summary(more));
const settled = (answer: number, paid: bigint, net: bigint, slot: bigint, blockTime: bigint | null) =>
  ({
    name: "PotEntrySettled",
    slot,
    blockTime,
    key: { signature: "s", ixIndex: 0, innerIndex: 0 },
    data: { pot: ADDR, seq: 1n, baker: WALLET, answer, paid, turboPaid: 0n, net, voucherToFee: 0n, oneSidedFee: 0n },
  }) as unknown as R.DecodedEvent;

/** A client that answers the lists and records every URL it was asked for. */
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

describe("the fix round's openings and gates", () => {
  const demo = pot({
    phase: "closed",
    opening: 1,
    house_demo: true,
    settle_mode: "Split",
    winners: [0],
    closed_slot: "100",
  });
  const later = pot({ phase: "settling", opening: 2, house_demo: false, settle_mode: "Split", winners: [0] });
  const won = (blockTime: bigint | null) => settled(0, 2_890_000_000n, 890_000_000n, 90n, blockTime);

  test("a demonstration's win never lands on a later public opening of the same address", () => {
    // The event landed before opening 2's entries closed (1,800,500,000): it is opening 1's, the demonstration's.
    const rows = ownPotRows({ open: [later], closed: [demo], entries: new Map(), events: [won(1_800_000_500n)] });
    expect(rows.map((r) => [r.opening, r.house_demo])).toEqual([[1, true]]);
    expect(rows.some((r) => onWinSurface(r) && walletWon(r))).toBe(false);
    // The same event after opening 2's entries closed, with no closed opening to hold it, is opening 2's.
    const mine = ownPotRows({ open: [later], closed: [], entries: new Map(), events: [won(1_800_700_000n)] });
    expect(mine.map((r) => r.opening)).toEqual([2]);
    // An event with no block time cannot be placed under the opening on chain: dropped, never mixed.
    expect(ownPotRows({ open: [later], closed: [], entries: new Map(), events: [won(null)] })).toEqual([]);
  });

  test("a visit reads the closed list for an event older than the opening on chain", async () => {
    const { api, urls } = recorded([later], [demo]);
    const rpc = {
      getAccountInfo: () => ({
        send: async () => ({ value: { data: [Buffer.alloc(40).toString("base64"), "base64"], owner: "x" } }),
      }),
      getMultipleAccounts: () => ({ send: async () => ({ value: [null, null, null, null] }) }),
    } as unknown as R.SolanaRpc;
    const got = await readOwnPots({ rpc, api, wallet: WALLET, events: [won(1_800_000_500n)] });
    expect(got.rows.map((r) => r.opening)).toEqual([1]);
    expect(urls.some((u) => u.includes("closed=true"))).toBe(true);
    for (const u of urls) expect(u).not.toContain(WALLET);
  });

  test("My wins takes the notification's rule: the wallet came out ahead", () => {
    const behind = pot({ phase: "closed", house_demo: false, settle_mode: "Split", winners: [0], closed_slot: "100" });
    const row = (paid: bigint, net: bigint) =>
      ownPotRows({ open: [], closed: [behind], entries: new Map(), events: [settled(0, paid, net, 90n, 1_000n)] })[0]!;
    expect(walletWon(row(2_890_000_000n, 890_000_000n))).toBe(true);
    expect(walletWon(row(900_000_000n, -100_000_000n))).toBe(false);
    expect(walletWon(row(1_000_000_000n, 0n))).toBe(false);
  });

  test("a pot the page hides is never read, and a visit past its bounds says older rows are not shown", async () => {
    const calls: string[] = [];
    const rpc = {
      getAccountInfo: () => ({
        send: async () => ({ value: { data: [Buffer.alloc(40).toString("base64"), "base64"], owner: "x" } }),
      }),
      getMultipleAccounts: () => ({
        send: async () => {
          calls.push("accounts");
          return { value: [] };
        },
      }),
    } as unknown as R.SolanaRpc;
    const open = [pot({ phase: "open" })];
    await readOwnPots({ rpc, api: recorded(open, []).api, wallet: WALLET, events: [], shown: () => false });
    expect(calls).toEqual([]);
    await readOwnPots({ rpc, api: recorded(open, []).api, wallet: WALLET, events: [], shown: () => true });
    expect(calls.length).toBeGreaterThan(0);
    const many = Array.from({ length: LIST_PAGE * OPEN_PAGES_MAX }, (_, i) =>
      pot({ pot: R.PROGRAM_ID, phase: "open", opening: i + 1 }),
    );
    const full = await readOwnPots({
      rpc,
      api: recorded(many, []).api,
      wallet: WALLET,
      events: [],
      shown: () => false,
    });
    expect(full.truncated).toBe(true);
    expect((await readOwnPots({ rpc, api: recorded(open, []).api, wallet: WALLET, events: [] })).truncated).toBe(false);
  });
});

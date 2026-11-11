/**
 * Purpose: the indexer on a USDC campaign and voucher (Sprint 37, lane s37a; Sprint 29's open item 1, 29b's open item
 *          2), no cluster: the events 40 to 42 stored and revived through the SDK's decoder; each payout's destination
 *          read from its transaction's `TransferChecked` (the baker's ATA, a frozen baker's escrow, a co-creator's
 *          escrow beside the creator's ATA), a payout held back recorded as reserved; an escrow's units owed until its
 *          release; a voucher loaded in USDC with its mint; the routes (an opening's payouts with its currency, a
 *          wallet's escrows, every escrow owed, a settlement's destination in the activity); a SOL payout writes no
 *          token row; and a second file built from the same chain equal to the first.
 * Version: 0.1.0
 * Sprint:  37 (lane s37a)
 */
import { describe, expect, test } from "bun:test";
import { Currency, SettleMode } from "@brot/sdk/read";

import { handle } from "../src/api/routes";
import { revive, STORED_EVENT, type StoredEvent } from "../src/codec";
import { dump, openStore } from "../src/db/store";
import { createIngest } from "../src/ingest";
import { ADDR, noLive, scripted, SOL, txOf } from "./fake-chain";
import * as V from "./fake-chain-v5";
import * as U from "./usdc-chain";

const AT = (c: string) => `${"1".repeat(31)}${c}`;
const [C, BAKER, FROZEN, MISSING, CREATOR, CO, VOUCHER, LOADER, MINT, FEES] = [
  ADDR(2),
  AT("A"),
  AT("B"),
  AT("C"),
  AT("D"),
  AT("E"),
  AT("F"),
  AT("G"),
  AT("H"),
  AT("J"),
];
const [S, SOL_C] = [ADDR(4), ADDR(5)];
const UNITS = 5_000_000n;

async function chain() {
  const vault = await U.vaultTokenOf(C);
  const pay = (destination: string, amount = UNITS) => ({ source: vault, mint: MINT, destination, amount });
  const [frozenEscrow, coEscrow] = [await U.escrowOf(C, FROZEN, MINT), await U.escrowOf(C, CO, MINT)];
  return {
    frozenEscrow,
    coEscrow,
    txs: [
      txOf("a", 10, [V.openedV5(C, { currency: Currency.Usdc, creator: CREATOR })]),
      U.withTransfers(txOf("b", 11, [V.entrySettled(C, 1n, BAKER, UNITS, SettleMode.Split)]), [
        pay(await U.ataOf(BAKER, MINT)),
      ]),
      U.withTransfers(txOf("c", 12, [V.entrySettled(C, 2n, FROZEN, UNITS, SettleMode.Split)]), [pay(frozenEscrow)]),
      txOf("d", 13, [U.payoutReserved(C, 3n, MISSING, await U.ataOf(MISSING, MINT), UNITS)]),
      U.withTransfers(txOf("e", 14, [U.shareSettled(C, 4n, CREATOR, 2n * UNITS, CO, UNITS)]), [
        pay(await U.ataOf(CREATOR, MINT), 2n * UNITS),
        pay(coEscrow),
      ]),
      txOf("f", 15, [U.escrowReleased(frozenEscrow, C, FROZEN, await U.ataOf(FROZEN, MINT), MINT, UNITS)]),
      U.withTransfers(txOf("g", 16, [V.voucherLoaded(VOUCHER, BAKER, LOADER, UNITS)]), [
        { source: await U.ataOf(LOADER, MINT), mint: MINT, destination: await U.vaultTokenOf(VOUCHER), amount: UNITS },
      ]),
      txOf("h", 17, [U.tokenFeesSwept(MINT, FEES, await U.ataOf(FEES, MINT), UNITS)]),
      txOf("i", 18, [V.openedV5(SOL_C, { id: 8n })]),
      txOf("j", 19, [V.entrySettled(SOL_C, 1n, S, SOL, SettleMode.Split)]),
    ],
  };
}

async function ingested() {
  const c = await chain();
  const store = openStore(":memory:");
  const report = await createIngest(scripted({ txs: c.txs }).rpc, store, { readLive: noLive }).refresh();
  expect(report).toMatchObject({ processed: 10, gaps: [] });
  return { store, ...c };
}

const get = async (s: ReturnType<typeof openStore>, path: string) =>
  (await handle(s, new Request(`http://127.0.0.1:4263${path}`), { corsOrigin: "*" }).json()) as Record<string, any>;

describe("the indexer in USDC", () => {
  test("events 40 to 42 stored and revived; each payout where its transfer went; a reserve as reserved", async () => {
    const { store, frozenEscrow, coEscrow } = await ingested();
    const stored = store.db
      .query(`SELECT ${STORED_EVENT} FROM events WHERE name IN ('PayoutReserved', 'TokenFeesSwept', 'EscrowReleased')`)
      .all() as StoredEvent[];
    expect(stored.map((row) => revive(row).name).sort()).toEqual([
      "EscrowReleased",
      "PayoutReserved",
      "TokenFeesSwept",
    ]);
    const rows = store.db
      .query("SELECT role, recipient, amount, destination, token_account, mint FROM token_payouts ORDER BY slot, role")
      .all();
    expect(rows).toEqual([
      {
        role: "baker",
        recipient: BAKER,
        amount: "5000000",
        destination: "ata",
        token_account: await U.ataOf(BAKER, MINT),
        mint: MINT,
      },
      {
        role: "baker",
        recipient: FROZEN,
        amount: "5000000",
        destination: "escrow",
        token_account: frozenEscrow,
        mint: MINT,
      },
      {
        role: "baker",
        recipient: MISSING,
        amount: "5000000",
        destination: "reserved",
        token_account: await U.ataOf(MISSING, MINT),
        mint: null,
      },
      {
        role: "co_creator",
        recipient: CO,
        amount: "5000000",
        destination: "escrow",
        token_account: coEscrow,
        mint: MINT,
      },
      {
        role: "creator",
        recipient: CREATOR,
        amount: "10000000",
        destination: "ata",
        token_account: await U.ataOf(CREATOR, MINT),
        mint: MINT,
      },
    ]);
    expect(store.db.query("SELECT count(*) AS n FROM token_payouts WHERE source = ?").get(SOL_C)).toEqual({ n: 0 });
    expect(store.db.query("SELECT currency, mint FROM vouchers WHERE voucher = ?").get(VOUCHER)).toEqual({
      currency: "Usdc",
      mint: MINT,
    });
  });

  test("the routes: an opening's payouts and currency, a wallet's escrows, the escrows still owed", async () => {
    const { store, frozenEscrow, coEscrow } = await ingested();
    const payouts = await get(store, `/api/v1/campaigns/${C}/payouts`);
    expect(payouts).toMatchObject({ campaign: C, opening: 1, currency: "Usdc" });
    expect(payouts.items.map((i: any) => [i.seq, i.role, i.destination])).toEqual([
      ["1", "baker", "ata"],
      ["2", "baker", "escrow"],
      ["3", "baker", "reserved"],
      ["4", "co_creator", "escrow"],
      ["4", "creator", "ata"],
    ]);
    const frozen = await get(store, `/api/v1/wallets/${FROZEN}/escrows`);
    expect(frozen.items).toEqual([
      {
        escrow: frozenEscrow,
        source: C,
        recipient: FROZEN,
        mint: MINT,
        owed: "0",
        released: "5000000",
        releases: 1,
        last_slot: "15",
      },
    ]);
    const owed = await get(store, "/api/v1/escrows");
    expect(owed.items.map((e: any) => [e.escrow, e.recipient, e.owed])).toEqual([[coEscrow, CO, "5000000"]]);
    const activity = await get(store, `/api/v1/campaigns/${C}/activity`);
    expect(activity.currency).toBe("Usdc");
    const settled = activity.items.filter((i: any) => i.type === "settlement" && i.recipient === FROZEN);
    expect(settled.map((i: any) => [i.destination, i.token_account])).toEqual([["escrow", frozenEscrow]]);
    expect((await get(store, `/api/v1/campaigns/${SOL_C}/activity`)).currency).toBe("Sol");
    const bad = handle(store, new Request(`http://127.0.0.1:4263/api/v1/escrows?wallet=${CO}`), { corsOrigin: "*" });
    expect(bad.status).toBe(400);
  });

  test("a second file built from the same chain holds the same USDC rows", async () => {
    const [a, b] = [await ingested(), await ingested()];
    const pick = (s: ReturnType<typeof openStore>) => {
      const d = dump(s);
      return [d.token_payouts, d.escrow_releases, d.voucher_tokens, d.vouchers];
    };
    expect(pick(b.store)).toEqual(pick(a.store));
    expect(pick(a.store)[0]!.length).toBe(5);
  });
});

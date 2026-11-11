/**
 * Purpose: the indexer's USDC rules of Sprint 37's fix round, no cluster: a wrapping program's transfer into the
 *          baker's ATA of a junk mint, in the same instruction, is ignored and the program's own transfer from the
 *          campaign's vault into the escrow recorded (the red team's 4); a Turbo-only payout and its escrow recorded
 *          (its 5); a reserve called three times keeps one row, gone once the payout lands (the coordinator's 9); two
 *          vouchers loaded in one instruction both in USDC (its 8); a release and a new move into the same escrow in one
 *          instruction ordered by their inner place, the escrow still owed (its 9).
 * Version: 0.1.0
 * Sprint:  37 (lane s37a, the fix round)
 */
import { describe, expect, test } from "bun:test";
import { Currency, SettleMode, type RpcTransaction } from "@brot/sdk/read";

import { handle } from "../src/api/routes";
import { openStore } from "../src/db/store";
import { createIngest } from "../src/ingest";
import { ADDR, noLive, scripted, txOf } from "./fake-chain";
import * as V from "./fake-chain-v5";
import * as U from "./usdc-chain";

const AT = (c: string) => `${"1".repeat(31)}${c}`;
const [C, BAKER, TURBO, MISSING, MINT, JUNK, ATTACKER, V1, V2, LOADER] = [
  ADDR(2),
  AT("A"),
  AT("B"),
  AT("C"),
  AT("H"),
  AT("J"),
  AT("K"),
  AT("L"),
  AT("M"),
  AT("N"),
];
const UNITS = 5_000_000n;

/** `tx` with its first instruction's inner list reordered by `order` (indexes into the current list). */
const reorder = (tx: RpcTransaction, order: number[]): RpcTransaction => {
  const [first, ...rest] = tx.meta!.innerInstructions!;
  const instructions = order.map((i) => first!.instructions[i]!);
  return { ...tx, meta: { ...tx.meta!, innerInstructions: [{ index: first!.index, instructions }, ...rest] } };
};

async function ingested() {
  const vault = await U.vaultTokenOf(C);
  const [bakerEscrow, turboEscrow] = [await U.escrowOf(C, BAKER, MINT), await U.escrowOf(C, TURBO, MINT)];
  const junk = {
    source: await U.ataOf(ATTACKER, JUNK),
    mint: JUNK,
    destination: await U.ataOf(BAKER, JUNK),
    amount: 1n,
  };
  const reserve = (seq: bigint) => U.payoutReserved(C, seq, MISSING, AT("P"), UNITS);
  const txs = [
    txOf("a", 10, [V.openedV5(C, { currency: Currency.Usdc })]),
    // A wrapper's junk transfer, then the program's own into the escrow, then its event.
    U.withTransfers(txOf("b", 11, [V.entrySettled(C, 1n, BAKER, UNITS, SettleMode.Split)]), [
      junk,
      { source: vault, mint: MINT, destination: bakerEscrow, amount: UNITS },
    ]),
    U.withTransfers(txOf("c", 12, [V.entrySettled(C, 2n, TURBO, 0n, SettleMode.Split, UNITS)]), [
      { source: vault, mint: MINT, destination: turboEscrow, amount: UNITS },
    ]),
    txOf("d", 13, [reserve(3n)]),
    txOf("e", 14, [reserve(4n)]),
    txOf("f", 15, [reserve(5n)]),
    // A wrapper loads two vouchers: each load's transfer, then its event ([t1, e1, t2, e2]).
    reorder(
      U.withTransfers(
        txOf("g", 16, [V.voucherLoaded(V1, BAKER, LOADER, UNITS), V.voucherLoaded(V2, BAKER, LOADER, UNITS)]),
        [
          { source: await U.ataOf(LOADER, MINT), mint: MINT, destination: await U.vaultTokenOf(V1), amount: UNITS },
          { source: await U.ataOf(LOADER, MINT), mint: MINT, destination: await U.vaultTokenOf(V2), amount: UNITS },
        ],
      ),
      [0, 2, 1, 3],
    ),
    // In one instruction: the baker's escrow released, then a new payout into it ([release, transfer, settled]).
    reorder(
      U.withTransfers(
        txOf("h", 17, [
          U.escrowReleased(bakerEscrow, C, BAKER, await U.ataOf(BAKER, MINT), MINT, UNITS),
          V.entrySettled(C, 6n, BAKER, UNITS, SettleMode.Split),
        ]),
        [{ source: vault, mint: MINT, destination: bakerEscrow, amount: UNITS }],
      ),
      [1, 0, 2],
    ),
  ];
  const store = openStore(":memory:");
  expect(await createIngest(scripted({ txs }).rpc, store, { readLive: noLive }).refresh()).toMatchObject({ gaps: [] });
  return { store, bakerEscrow, turboEscrow, txs };
}

describe("the indexer's USDC fix round", () => {
  test("a wrapper's transfer is ignored; a Turbo-only payout and its escrow are recorded", async () => {
    const { store, bakerEscrow, turboEscrow } = await ingested();
    const rows = store.db
      .query("SELECT recipient, mint, amount, destination, token_account FROM token_payouts WHERE slot IN (11, 12)")
      .all();
    expect(rows).toEqual([
      { recipient: BAKER, mint: MINT, amount: "5000000", destination: "escrow", token_account: bakerEscrow },
      { recipient: TURBO, mint: MINT, amount: "5000000", destination: "escrow", token_account: turboEscrow },
    ]);
  });

  test("a reserve called three times keeps one row, the latest", async () => {
    const { store } = await ingested();
    const reserved = store.db.query("SELECT slot FROM token_payouts WHERE destination = 'reserved'").all();
    expect(reserved).toEqual([{ slot: 15 }]);
  });

  test("two vouchers loaded in one instruction are both in USDC", async () => {
    const { store } = await ingested();
    const rows = store.db.query("SELECT voucher, currency, mint FROM vouchers ORDER BY voucher").all();
    expect(rows).toEqual([
      { voucher: V1, currency: "Usdc", mint: MINT },
      { voucher: V2, currency: "Usdc", mint: MINT },
    ]);
  });

  test("a release then a new move in one instruction, ordered by their inner place: the escrow still owes", async () => {
    const { store, bakerEscrow } = await ingested();
    const answer = handle(store, new Request(`http://127.0.0.1:4266/api/v1/wallets/${BAKER}/escrows`), {
      corsOrigin: "*",
    });
    const items = ((await answer.json()) as { items: { escrow: string; owed: string; releases: number }[] }).items;
    expect(items.map((e) => [e.escrow, e.owed, e.releases])).toEqual([[bakerEscrow, "5000000", 1]]);
  });

  test("a payout that lands removes its reserve row", async () => {
    const { txs } = await ingested();
    const paid = U.withTransfers(txOf("i", 18, [V.entrySettled(C, 7n, MISSING, UNITS, SettleMode.Split)]), [
      { source: await U.vaultTokenOf(C), mint: MINT, destination: await U.ataOf(MISSING, MINT), amount: UNITS },
    ]);
    const store = openStore(":memory:");
    await createIngest(scripted({ txs: [...txs, paid] }).rpc, store, { readLive: noLive }).refresh();
    const rows = store.db.query("SELECT destination FROM token_payouts WHERE recipient = ?").all(MISSING);
    expect(rows).toEqual([{ destination: "ata" }]);
  });
});

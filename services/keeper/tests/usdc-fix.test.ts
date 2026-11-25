/**
 * Purpose: the keeper's rules of Sprint 37's fix round, pure: the escrows' rent alert from the RPC's rents, only when
 *          fewer than three escrow rents are left; the indexer's owed escrows read page by page against the indexer's
 *          own route (its limit of 500 enforced), each row checked against its derivation; a refusal of the escrow
 *          slots known by its code, refused or failed on the cluster; a reserve becoming usable is no flip; who a creator
 *          share pays now (the co-creator's part its own); the co-creator's part planned and the close waiting for it;
 *          a landed reserve is no progress. No cluster: the indexer is its own handler on 127.0.0.1 at a port the system
 *          gives (port 0, Sprint 49's fix round), and the refused case reads a port that was just freed.
 * Version: 0.1.0
 * Sprint:  37 (lane s37a, the fix round)
 */
import { describe, expect, test } from "bun:test";
import { getAddressDecoder, type Address } from "@solana/kit";
import { Currency, SettleMode, Status, escrowAddress } from "@brot/sdk/read";

import { handle } from "../../indexer/src/api/routes";
import { openStore } from "../../indexer/src/db/store";
import { reservedOnly, type ItemResult } from "../src/landing";
import { closable, planCampaign, shareOpen, type Step } from "../src/settle-plan";
import { payoutsDue } from "../src/usdc-build";
import { INDEXER_PAGE, seedFromIndexer } from "../src/usdc-escrows";
import { escrowRentLow } from "../src/usdc-fee-vault-watch";
import { ESCROW_REQUIRED, slotRefusal, TAIL_NOT_EXPECTED } from "../src/usdc-land";
import { createUsdcState, observe } from "../src/usdc-state";
import { at, campaignWith, configWith, KEY } from "./kit/accounts";

const [MINT, CREATOR, CO, SOURCE, PAYER] = [KEY(20), KEY(21), KEY(22), KEY(23), KEY(24)];
const nth = (i: number): Address => {
  const bytes = new Uint8Array(32).fill(9);
  new DataView(bytes.buffer).setUint32(0, i + 1);
  return getAddressDecoder().decode(bytes);
};
const result = (over: Partial<ItemResult>): ItemResult => ({
  key: "k",
  kind: "settleEntry",
  detail: null,
  outcome: "landed",
  ...over,
});

describe("the escrows' rent", () => {
  test("escrow_rent_low only under three escrow rents above the RPC's minimum, once the config has a USDC mint", () => {
    const rents = { feeVault: 900_000n, token: 2_000_000n };
    const usdc = configWith({ usdcMint: MINT });
    const vault = (spare: bigint) => ({ lamports: rents.feeVault + spare });
    expect(escrowRentLow(vault(6_000_000n), usdc, rents)).toBeNull();
    expect(escrowRentLow(vault(5_999_999n), usdc, rents)?.detail).toMatchObject({ thresholdLamports: 6_000_000 });
    expect(escrowRentLow(vault(0n), configWith(), rents)).toBeNull(); // no mint: no escrow can be opened
    expect(escrowRentLow(vault(0n), usdc, undefined)).toBeNull(); // no rents read: nothing judged
  });
});

describe("the indexer's owed escrows", () => {
  test("paged at the indexer's own limit until a short page; a row whose escrow is not its derivation is skipped", async () => {
    const store = openStore(":memory:");
    const insert = store.db.prepare(
      `INSERT INTO token_payouts (signature, ix_index, inner_index, role, source, recipient, mint, amount, destination,
         token_account, slot, ord, block_time) VALUES (?, 0, 0, 'baker', ?, ?, ?, '5', 'escrow', ?, ?, ?, NULL)`,
    );
    const total = INDEXER_PAGE + 1;
    for (let i = 0; i < total; i++) {
      const recipient = nth(i);
      insert.run(`sig${i}`, SOURCE, recipient, MINT, await escrowAddress(SOURCE, recipient, MINT), i, i);
    }
    insert.run("forged", SOURCE, nth(total), MINT, nth(total + 1), total, total); // not the derived escrow
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch: (request) => handle(store, request, { corsOrigin: "*" }),
    });
    const base = `http://127.0.0.1:${server.port}`;
    try {
      const state = createUsdcState();
      expect(await seedFromIndexer(state, base)).toBe(total);
      expect(state.escrows.has(nth(total + 1))).toBe(false);
    } finally {
      server.stop(true);
    }
    // The server just stopped: nothing listens at its port now, so the read fails as an unreachable indexer does.
    const logged: string[] = [];
    expect(await seedFromIndexer(createUsdcState(), base, (e) => void logged.push(e))).toBe(0);
    expect(logged).toEqual(["escrows-indexer-failed"]);
  });
});

describe("the slots, the flips and the progress", () => {
  test("a refusal of the slots by its code, refused or failed on the cluster; nothing else", () => {
    expect(slotRefusal(result({ outcome: "refused", code: ESCROW_REQUIRED }))).toBe(ESCROW_REQUIRED);
    expect(slotRefusal(result({ outcome: "failed", code: TAIL_NOT_EXPECTED }))).toBe(TAIL_NOT_EXPECTED);
    expect(slotRefusal(result({ outcome: "refused", code: 6123 }))).toBeNull();
    expect(slotRefusal(result({ outcome: "landed", code: ESCROW_REQUIRED }))).toBeNull();
  });

  test("an ATA opened since (reserve to usable) is no flip; usable to escrow is", () => {
    const s = createUsdcState();
    observe(s, SOURCE, CREATOR, "reserve");
    expect(observe(s, SOURCE, CREATOR, "usable")).toBe(false);
    expect(observe(s, SOURCE, CREATOR, "escrow")).toBe(true);
    expect(observe(s, SOURCE, CREATOR, "usable")).toBe(true);
  });

  test("a landed reserve is no progress; a landed payout is", () => {
    expect(reservedOnly(result({ events: ["PayoutReserved"] }))).toBe(true);
    expect(reservedOnly(result({ events: ["EntrySettled"] }))).toBe(false);
    expect(reservedOnly(result({}))).toBe(false);
  });
});

describe("the co-creator's part", () => {
  const share: Step = { kind: "creatorShare", campaign: SOURCE, creator: CREATOR, claim: false, coCreator: CO };
  const split = { coCreator: CO, creatorShare: 1_000n, coCreatorShareBps: 3_000, creator: CREATOR };

  test("a creator share pays now only a part above zero not settled yet", () => {
    const due = (over = {}) => payoutsDue(share, campaignWith({ ...split, ...over })).map((p) => p.wallet);
    expect(due()).toEqual([CREATOR, CO]);
    expect(due({ creatorShareSettled: true })).toEqual([CO]);
    expect(due({ coCreatorShareBps: 0 })).toEqual([CREATOR]);
    expect(due({ coCreatorShareBps: 10_000 })).toEqual([CO]);
  });

  test("the co-creator's part is planned until settled, and the close waits for it and for its reserve", () => {
    const c = { ...split, status: Status.Settled, settleMode: SettleMode.Split, creatorShareSettled: true };
    const flags = { feeCollected: true, prizeSettled: true, rentPayer: PAYER };
    const open = at(31, { ...c, ...flags });
    expect(shareOpen(open.campaign)).toBe(true);
    expect(planCampaign(open, null, 0n, false).map((s) => s.kind)).toEqual(["creatorShare"]);
    expect(closable(open.campaign)).toBe(false);
    const done = at(31, { ...c, ...flags, coCreatorShareSettled: true });
    expect(planCampaign(done, null, 0n, false).map((s) => s.kind)).toEqual(["close"]);
    expect(closable(campaignWith({ ...c, ...flags, coCreatorShareSettled: true, coCreatorShareReserved: 1n }))).toBe(
      false,
    );
    // A reserved creator share is paid by the close only to a SOL creator who pays the rent.
    const reserved = { ...c, ...flags, coCreatorShareSettled: true, creatorShareReserved: 5n, rentPayer: CREATOR };
    expect(closable(campaignWith(reserved))).toBe(true);
    expect(closable(campaignWith({ ...reserved, currency: Currency.Usdc }))).toBe(false);
  });
});

/**
 * Purpose: the shared schemas of the indexer's USDC answers (lane s37a's routes, read by the site since lane s37b's fix
 *          round): an opening's token payouts with each part's destination (ATA, escrow, reserved), a wallet's escrows,
 *          and a campaign activity's `currency` and a settlement's `destination`, which a SOL page may leave out.
 *          Filter: `bun test tests/ -t "the indexer's USDC answers"`.
 * Version: 0.0.1
 * Sprint:  37 (lanes s37a and s37b)
 */
import { describe, expect, test } from "bun:test";

import { CampaignActivitySchema, CampaignPayoutsSchema, WalletEscrowsSchema } from "@brot/sdk/schemas";

const A = "So11111111111111111111111111111111111111112";
const B = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const SIG = "5".repeat(88);
const fresh = { as_of_slot: "10", chain_time: "1800000000" };
const part = {
  seq: "4",
  role: "baker",
  recipient: A,
  mint: B,
  amount: "900000000",
  destination: "escrow",
  token_account: B,
  slot: "9",
  signature: SIG,
  block_time: null,
};

describe("the indexer's USDC answers", () => {
  test("an opening's payouts, each with where it went; a reserved part has no token account", () => {
    const ok = {
      ...fresh,
      campaign: A,
      opening: 1,
      currency: "Usdc",
      items: [part, { ...part, destination: "reserved", token_account: null }],
    };
    expect(CampaignPayoutsSchema.parse(ok).items.map((i) => i.destination)).toEqual(["escrow", "reserved"]);
    expect(() => CampaignPayoutsSchema.parse({ ...ok, items: [{ ...part, destination: "wallet" }] })).toThrow();
    expect(() => CampaignPayoutsSchema.parse({ ...ok, currency: "USD" })).toThrow();
    expect(() => CampaignPayoutsSchema.parse({ ...ok, items: [{ ...part, amount: "-1" }] })).toThrow();
  });

  test("a wallet's escrows with what each still owes", () => {
    const escrow = {
      escrow: B,
      source: A,
      recipient: A,
      mint: B,
      owed: "900000000",
      released: "0",
      releases: 0,
      last_slot: "9",
    };
    expect(WalletEscrowsSchema.parse({ ...fresh, wallet: A, items: [escrow] }).items[0].owed).toBe("900000000");
    expect(() => WalletEscrowsSchema.parse({ ...fresh, wallet: A, items: [{ ...escrow, releases: -1 }] })).toThrow();
  });

  test("a campaign's activity names its currency and a USDC settlement's destination; a SOL page may leave both out", () => {
    const settlement = {
      type: "settlement",
      signature: SIG,
      slot: "9",
      block_time: null,
      campaign: A,
      opening: 1,
      seq: "4",
      recipient: A,
      role: "baker",
      paid: "1",
      mode: null,
    };
    const page = { ...fresh, campaign: A, opening: 1, items: [settlement], next_before: null };
    expect(CampaignActivitySchema.parse(page).currency).toBeUndefined();
    const usdc = { ...page, currency: "Usdc", items: [{ ...settlement, destination: "ata", token_account: B }] };
    expect(CampaignActivitySchema.parse(usdc).currency).toBe("Usdc");
  });
});

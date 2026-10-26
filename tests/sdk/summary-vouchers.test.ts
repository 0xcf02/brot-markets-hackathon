/**
 * Purpose: the signed-bytes summary of Sprint 27's instructions (A-3; V5-PROGRAM-SPEC 1.0.4 sections 5.6 and 5.8):
 *          each of the four, as the SDK builds it, is trusted, says what it does and counts what can leave the
 *          signer's wallet (a seeder's bound, a voucher and its rent, a spend's Turbo bound, nothing for a reclaim);
 *          a user join takes its SOL/USD slot and says its USD value is recorded; and a join or a spend short of
 *          that slot, or with one more account, is not the shape the program takes, so not trusted. Filter:
 *          `bun test tests/ -t "Sprint 27's summary"`.
 * Version: 0.1.0
 * Sprint:  27 (seeders, USD at entry and vouchers)
 */
import { describe, expect, test } from "bun:test";
import { AccountRole, generateKeyPairSigner, type Instruction } from "@solana/kit";

import { SOL_USD_ACCOUNT, Side } from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import * as P from "../brot/program";

/** A 96-byte account at the runtime's default rent: 6,960 lamports a byte with its 128-byte header. */
const VOUCHER_RENT = (96n + 128n) * 6_960n;
const itemOf = (ix: Instruction) => T.summarizeInstructions([ix]).items[0];
const withAccounts = (ix: Instruction, accounts: Instruction["accounts"]): Instruction => ({ ...ix, accounts });

async function world() {
  const [baker, loader, other] = await Promise.all([1, 2, 3].map(() => generateKeyPairSigner()));
  const campaign = (await generateKeyPairSigner()).address;
  return { baker, loader, other, campaign };
}

describe("Sprint 27's summary", () => {
  test("each of the four is trusted, says what it does and counts what can leave the wallet", async () => {
    const { baker, loader, campaign } = await world();
    const terms = { campaign, metricAccount: P.BTC_USD_ACCOUNT, side: Side.Yes, minReturnBps: 0, joinIndex: 0 };
    const built = [
      await T.buildSeederJoinCampaign({
        ...{ seeder: baker, ...terms, usd: 600n, maxLamports: 4n * P.SOL },
        ...{ expectedEntryTotal: 0n, expectedParamsVersion: 3 },
      }),
      await T.buildVoucherLoad({ loader, baker: baker.address, lamports: P.SOL, nonce: 7n }),
      await T.buildJoinWithVoucher({ baker, ...terms, nonce: 7n, loader: loader.address, expectedEntryTotal: 0n }),
      await T.buildVoucherReclaim({
        voucher: (await P.voucherPda(baker.address, 7n)) as never,
        loader: loader.address,
      }),
    ];
    const summary = T.summarizeInstructions(built);
    expect(summary.trusted).toBe(true);
    expect(summary.lamportsAtMost).toBe(4n * P.SOL + P.SOL + VOUCHER_RENT);
    const [seeder, load, spend, reclaim] = summary.items.map((item) => item.text);
    expect(seeder).toContain("Seeder entry");
    expect(seeder).toContain("US$600, at most 4.000000000 SOL");
    expect(seeder).toContain("below US$150.00 when it lands");
    expect(seeder).toContain("under creation rules version 3");
    expect(seeder).toContain("after the campaign's seeder window");
    expect(load).toContain(`Load a voucher of 1.000000000 SOL for ${baker.address} (nonce 7)`);
    expect(load).toContain(`signed by ${loader.address} as the voucher authority or the admin`);
    expect(spend).toContain(`as ${baker.address}'s entry`);
    expect(spend).toContain("from the voucher, not from the baker's wallet");
    expect(spend).toContain("its voucher principal goes to Brot's fee vault, never to the baker");
    expect(spend).toContain("no Turbo");
    expect(reclaim).toContain(`go back to its loader ${loader.address}`);
  });

  test("a user join takes the SOL/USD account in its slot and records its USD value", async () => {
    const { baker, campaign } = await world();
    const ix = await T.buildJoinCampaign({
      ...{ baker, campaign, metricAccount: P.BTC_USD_ACCOUNT, side: Side.No, amount: P.SOL },
      ...{ minReturnBps: 0, expectedEntryTotal: 0n, joinIndex: 0 },
    });
    expect(ix.accounts![7]).toEqual({ address: SOL_USD_ACCOUNT, role: AccountRole.READONLY });
    const item = itemOf(ix);
    expect([item.trusted, item.lamportsAtMost]).toEqual([true, P.SOL]);
    expect(item.text).toContain("its USD value recorded at Pyth's SOL/USD price");
  });

  test("a join or a spend short of its SOL/USD slot, or with one account more, is not trusted", async () => {
    const { baker, loader, other, campaign } = await world();
    const terms = { campaign, metricAccount: P.BTC_USD_ACCOUNT, side: Side.Yes, minReturnBps: 0, joinIndex: 0 };
    const extra = { address: other.address, role: AccountRole.READONLY };
    for (const ix of [
      await T.buildJoinCampaign({ baker, ...terms, amount: P.SOL, expectedEntryTotal: 0n }),
      await T.buildJoinWithVoucher({ baker, ...terms, nonce: 1n, loader: loader.address, expectedEntryTotal: 0n }),
    ]) {
      const accounts = ix.accounts!;
      expect(itemOf(ix).trusted).toBe(true);
      expect(itemOf(withAccounts(ix, [...accounts.slice(0, 7), ...accounts.slice(8)])).trusted).toBe(false);
      expect(itemOf(withAccounts(ix, [...accounts, extra])).trusted).toBe(false);
    }
  });
});

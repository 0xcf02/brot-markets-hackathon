/**
 * Purpose: the SDK's side of the pool-price kind (Sprint 43) that needs no binary: an opening of each of the three
 *          kinds passes the pool's record, mint and two vaults read-only after its listed slots, and only that kind
 *          does; the summary trusts exactly that shape and names the four; the window's track and close are said with
 *          the rent the track may take; a team void or an admin decision naming either pool silence is refused, as
 *          the program refuses it (`signed_reason`); and the two silences' fee classes. Filter:
 *          `bun test tests/ -t "the pool-price kind in the SDK"`.
 * Version: 0.0.1
 * Sprint:  43 (the pool-price kind)
 */
import { describe, expect, test } from "bun:test";
import { AccountRole, generateKeyPairSigner, type Address, type Instruction } from "@solana/kit";

import { campaignAddress, poolWindowAddress, ReaderKind, VoidReason, voidClassOf } from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import * as P from "../brot/program";

const itemOf = (ix: Instruction) => T.summarizeInstructions([ix]).items[0];
const withAccounts = (ix: Instruction, accounts: Instruction["accounts"]): Instruction => ({ ...ix, accounts });
const addresses = async (n: number): Promise<Address[]> =>
  Promise.all(Array.from({ length: n }, async () => (await generateKeyPairSigner()).address));

const question = {
  id: 43n,
  kind: ReaderKind.PoolPriceAverage,
  direction: P.Direction.Below,
  target: 1n << 32n,
  deadlineAt: 2_000_000_000n,
};

describe("the pool-price kind in the SDK", () => {
  test("each opening passes the pool's four accounts read-only after its listed slots; the summary names them", async () => {
    const [creator, opener] = await Promise.all([generateKeyPairSigner(), generateKeyPairSigner()]);
    const [pool, record, mint, vault0, vault1] = await addresses(5);
    const at = { metricAccount: pool, poolAccounts: [record, mint, vault0, vault1] as const };
    const paid = { ...question, tier: P.Tier.Loaf, maxLamports: 9n * P.SOL, expectedParamsVersion: 0 };
    const free = { ...question, expectedParamsVersion: 0 };
    for (const [ix, listed] of [
      [await T.buildOpenCampaign({ creator, args: paid, ...at }), 10],
      [await T.buildOpenWithCredit({ creator, args: { ...free, tier: P.Tier.Loaf }, ...at }), 11],
      [await T.buildHouseOpenCampaign({ opener, args: free, ...at }), 10],
    ] as const) {
      const accounts = ix.accounts!;
      expect(accounts.slice(listed)).toEqual(
        at.poolAccounts.map((address) => ({ address, role: AccountRole.READONLY })),
      );
      const item = itemOf(ix);
      expect(item.trusted).toBe(true);
      expect(item.text).toContain(`PoolPriceAverage of Raydium CPMM pool ${pool}`);
      expect(item.text).toContain(
        `with the pool's record ${record}, its token's mint ${mint} and its vaults ${vault0}`,
      );
      // One writable, one missing, or one more: not the shape the program takes, so not trusted.
      for (const shape of [
        [...accounts.slice(0, listed + 3), { address: vault1, role: AccountRole.WRITABLE }],
        accounts.slice(0, listed + 3),
        [...accounts, { address: pool, role: AccountRole.READONLY }],
      ])
        expect(itemOf(withAccounts(ix, shape)).trusted).toBe(false);
    }
    // Only this kind takes them, and it takes all four.
    await expect(T.buildOpenCampaign({ creator, args: paid, metricAccount: pool })).rejects.toThrow("PoolPriceAverage");
    const three = [record, mint, vault0] as unknown as typeof at.poolAccounts;
    await expect(
      T.buildOpenCampaign({ creator, args: paid, metricAccount: pool, poolAccounts: three }),
    ).rejects.toThrow("all four");
    const supply = { ...paid, kind: ReaderKind.SupplyAtMost };
    await expect(T.buildOpenCampaign({ creator, args: supply, ...at })).rejects.toThrow("only PoolPriceAverage");
  });

  test("the window's track names its rent, at most one window's; its close returns it to the payer", async () => {
    const payer = await generateKeyPairSigner();
    const [campaign, [pool, record]] = [await campaignAddress(43n), await addresses(2)];
    const window = await poolWindowAddress(campaign);
    const track = T.summarizeInstructions([await T.buildTrackPoolWindow({ payer, campaign, pool, record })]);
    expect(track.trusted).toBe(true);
    expect(track.lamportsAtMost).toBe(T.DEFAULT_POOL_WINDOW_RENT);
    expect(T.DEFAULT_POOL_WINDOW_RENT).toBe(4_120_320n);
    expect(track.items[0].text).toContain(`into campaign ${campaign}'s window ${window}`);
    const close = T.summarizeInstructions([await T.buildClosePoolWindow({ campaign, payer: payer.address })]);
    expect([close.trusted, close.lamportsAtMost]).toEqual([true, 0n]);
    expect(close.items[0].text).toContain(`its rent back to ${payer.address}`);
  });

  test("neither pool silence may be signed; PoolTooQuiet refunds the opening fee, PoolSwapsDisabled keeps it", async () => {
    const [team, campaign] = [await generateKeyPairSigner(), await campaignAddress(9n)];
    for (const reason of [VoidReason.PoolTooQuiet, VoidReason.PoolSwapsDisabled]) {
      const ix = await T.buildTeamVoidCampaign({ teamMember: team, campaign, reason, noteHash: new Uint8Array(32) });
      const summary = T.summarizeInstructions([ix]);
      expect(summary.trusted).toBe(false);
      expect(summary.items[0].text).toContain(
        `the program refuses ${VoidReason[reason]} as a team's or the admin's void reason (BadInstructionData)`,
      );
    }
    expect([voidClassOf(VoidReason.PoolTooQuiet), voidClassOf(VoidReason.PoolSwapsDisabled)]).toEqual([
      "HouseFailure",
      "OutsideCause",
    ]);
  });
});

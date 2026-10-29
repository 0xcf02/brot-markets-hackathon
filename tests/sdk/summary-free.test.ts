/**
 * Purpose: the signed-bytes summary of Sprint 25's four instructions (A-3; V5-PROGRAM-SPEC sections 5.2 and 5.3): each,
 *          as the SDK builds it, is trusted and says what it does, and nothing leaves the signer's wallet but rents (a
 *          credit spent from the creator's own record, nothing paid; a house campaign free, its share Brot's; a grant
 *          replacing the balances on the revision it names; a close returning every lamport to the stored payer). A
 *          graduation opening of either kind takes exactly one read-only config after its listed slots; a co-creator
 *          named by either field is flagged; a cancel names who may sign it, for both readings when the campaign was
 *          not read. Filter: `bun test tests/ -t "the free openings' summary"`.
 * Version: 0.1.0
 * Sprint:  25 (house campaigns and Levain credits; the review round's summary tests)
 */
import { describe, expect, test } from "bun:test";
import { AccountRole, generateKeyPairSigner, type Instruction } from "@solana/kit";

import { campaignAddress, Origin, ReaderKind, type Campaign } from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import * as P from "../brot/program";

const question = {
  id: 9n,
  kind: ReaderKind.PriceTouch,
  feedId: P.BTC_USD_FEED_ID,
  target: 1n,
  deadlineAt: 2_000_000_000n,
  expectedParamsVersion: 3,
};
const curve = { id: 10n, kind: ReaderKind.DbcGraduated, target: 85n * P.SOL, deadlineAt: 2_000_000_000n };
const itemOf = (ix: Instruction) => T.summarizeInstructions([ix]).items[0];
const withAccounts = (ix: Instruction, accounts: Instruction["accounts"]): Instruction => ({ ...ix, accounts });

async function signers() {
  const [kol, opener, authority, creator] = await Promise.all([1, 2, 3, 4].map(() => generateKeyPairSigner()));
  return { kol, opener, authority, creator };
}

describe("the free openings' summary", () => {
  test("each of the four is trusted, says what it does and takes nothing from a wallet but rents", async () => {
    const { kol, opener, authority, creator } = await signers();
    const grant = { creator: creator.address, loaf: 3, batch: 2, bakery: 1, level: 2, expiresAt: 1_805_155_200n };
    const built = [
      await T.buildOpenWithCredit({ creator: kol, args: { ...question, tier: P.Tier.Batch } }),
      await T.buildHouseOpenCampaign({ opener, args: question }),
      await T.buildCreditsSet({ authority, grant: { ...grant, expectedRevision: 4 } }),
      await T.buildCreditsClose({ authority, creator: creator.address, rentPayer: authority.address }),
    ];
    const summary = T.summarizeInstructions(built);
    expect([summary.trusted, summary.lamportsAtMost]).toEqual([true, 0n]);
    const [credit, house, set, close] = summary.items.map((item) => item.text);
    expect(credit).toContain(`one Batch Levain credit from its record`);
    expect(credit).toContain("nothing is paid");
    expect(credit).not.toContain("co-creator");
    expect(house).toContain(`opened by ${opener.address}`);
    expect(house).toContain("its creator share goes to Brot's fee vault with the fee");
    expect(set).toContain(`Set ${creator.address}'s Levain credits to 3 Loaf, 2 Batch and 1 Bakery (level 2)`);
    expect(set).toContain("unless its record is at revision 4");
    expect(close).toContain(`its rent back to ${authority.address}`);
  });

  test("a graduation opening of either kind takes one read-only config after its listed slots, nothing else", async () => {
    const { kol, opener } = await signers();
    const [pool, config] = await Promise.all([1, 2].map(async () => (await generateKeyPairSigner()).address));
    const args = { ...curve, expectedParamsVersion: 0 };
    const at = { metricAccount: pool, curveConfig: config };
    for (const [ix, listed] of [
      [await T.buildOpenWithCredit({ creator: kol, args: { ...args, tier: P.Tier.Loaf }, ...at }), 11],
      [await T.buildHouseOpenCampaign({ opener, args, ...at }), 10],
    ] as const) {
      const accounts = ix.accounts!;
      expect(accounts.slice(listed)).toEqual([{ address: config, role: AccountRole.READONLY }]);
      const item = itemOf(ix);
      expect(item.trusted).toBe(true);
      expect(item.text).toContain(`with its curve config ${config}`);
      // Writable, followed by another account, or missing: not the shape the program takes, so not trusted.
      for (const shape of [
        [...accounts.slice(0, listed), { address: config, role: AccountRole.WRITABLE }],
        [...accounts, { address: pool, role: AccountRole.READONLY }],
        accounts.slice(0, listed),
      ])
        expect(itemOf(withAccounts(ix, shape)).trusted).toBe(false);
    }
  });

  test("a co-creator is named in words and must sign; a cancel names who may sign it", async () => {
    const { kol, opener } = await signers();
    const ix = await T.buildOpenWithCredit({ creator: kol, args: { ...question, tier: P.Tier.Loaf } });
    // Sprint 29: the co-creator's key at bytes 80..112 of the data with no signing slot is refused; a split alone is
    // said, and the program refuses it while the CO_CREATOR switch is off.
    const keyed = Uint8Array.from(ix.data ?? []);
    keyed[80] = 1;
    expect(itemOf({ ...ix, data: keyed }).text).toContain("the co-creator the arguments name does not sign");
    const split = Uint8Array.from(ix.data ?? []);
    split[112] = 1;
    expect(itemOf({ ...ix, data: split }).text).toContain("takes 1 bps (0.01%) of the creator share");
    const co = { signer: opener, shareBps: 3_000 };
    const named = await T.buildOpenWithCredit({
      creator: kol,
      args: { ...question, tier: P.Tier.Loaf },
      coCreator: co,
    });
    const said = itemOf(named);
    expect([said.trusted, said.text.includes(`with co-creator ${opener.address}`)]).toEqual([true, true]);
    const campaign = await campaignAddress(question.id);
    const cancel = await T.buildCreatorCancelCampaign({ canceller: opener, campaign });
    expect(itemOf(cancel).text).toContain("as its creator (for a house campaign, as the house opener or a team key)");
    const none = { sponsorPrizeLamports: 0n, sponsorBrotLamports: 0n };
    const house = { origin: Origin.House, creditUsed: false, ...none } as Campaign;
    const read = T.summarizeInstructions([cancel], { context: { campaigns: new Map([[campaign, house]]) } });
    expect(read.items[0].text).toContain(`for the house ${opener.address}`);
    expect(read.items[0].text).toContain("a house campaign holds no prize of its own and no opening fee");
  });
});

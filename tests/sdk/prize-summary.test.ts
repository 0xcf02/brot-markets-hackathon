/**
 * Purpose: the signed-bytes summary of Sprint 26's instructions (A-3; V5-PROGRAM-SPEC 1.0.5 section 5.5): an add, as
 *          the SDK builds it, is trusted, says where each part goes and counts its bound and the PrizeSponsor's rent as
 *          what can leave the sponsor's wallet, its split exact when the screen read the campaign; a settlement takes
 *          nothing from anyone; an add short of a slot or with one more is not the shape the program takes; and a
 *          voucher's reclaim names the fee vault it goes to once its loader holds no role; and a cancel names what
 *          it does to the added prizes (the review round, Ronaldo 2026-10-27).
 *          Filter: `bun test tests/ -t "Sprint 26's summary"`.
 * Version: 0.0.1
 * Sprint:  26 (sponsorship by added prizes)
 */
import { describe, expect, test } from "bun:test";
import { AccountRole, generateKeyPairSigner, type Instruction } from "@solana/kit";

import { feeVaultAddress, Origin, ReaderKind, type Campaign } from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import * as P from "../brot/program";

/** A 128-byte account at the runtime's default rent: 6,960 lamports a byte with its 128-byte header. */
const PRIZE_RENT = (128n + 128n) * 6_960n;
const itemOf = (ix: Instruction, campaigns?: Map<string, Campaign>) =>
  T.summarizeInstructions([ix], { context: { campaigns } }).items[0];

describe("Sprint 26's summary", () => {
  test("an add is trusted, says where each part goes and counts its bound and its rent", async () => {
    const sponsor = await generateKeyPairSigner();
    const campaign = await P.campaignPda(5n);
    const add = await T.buildSponsorAddPrize({
      ...{ sponsor, campaign, usd: 2_500n, maxLamports: 21n * P.SOL, expectedParamsVersion: 3 },
    });
    const item = itemOf(add);
    expect([item.name, item.trusted, item.lamportsAtMost]).toEqual(["SponsorAddPrize", true, 21n * P.SOL + PRIZE_RENT]);
    for (const words of [
      `Add a prize to campaign ${campaign}`,
      `from ${sponsor.address} under creation rules version 3`,
      "US$2500, at most 21.000000000 SOL",
      "split at the campaign's prize share",
      "Brot's part waits in the campaign until it closes",
      "refused for the admin or a team key",
    ])
      expect(item.text).toContain(words);
    // With the campaign read, the split in numbers (a Batch's 80/20): the fields the summary names a campaign by.
    const stored = { id: 5n, kind: ReaderKind.SupplyAtMost, metricAccount: campaign, target: 1n, epoch: 0n };
    const times = { entriesCloseAt: 0n, deadlineAt: 0n, sponsorPrizeBps: 8_000 };
    const read = new Map([[campaign as string, { ...stored, ...times } as unknown as Campaign]]);
    expect(itemOf(add, read).text).toContain("80.00% of it the pot part and 20.00% Brot's part");
  });

  test("a settlement takes nothing; an add of another shape is not trusted; a reclaim names the fee vault", async () => {
    const sponsor = await generateKeyPairSigner();
    const campaign = await P.campaignPda(5n);
    const settle = itemOf(await T.buildSettleSponsorPrize({ campaign, sponsor: sponsor.address }));
    expect([settle.trusted, settle.lamportsAtMost]).toEqual([true, 0n]);
    expect(settle.text).toContain(`Settle ${sponsor.address}'s added prize on campaign ${campaign}`);
    const add = await T.buildSponsorAddPrize({
      ...{ sponsor, campaign, usd: 500n, maxLamports: P.SOL, expectedParamsVersion: 0 },
    });
    const accounts = add.accounts ?? [];
    expect(itemOf({ ...add, accounts: accounts.slice(0, -1) }).trusted).toBe(false);
    const extra = { address: campaign, role: AccountRole.WRITABLE };
    expect(itemOf({ ...add, accounts: [...accounts, extra] }).trusted).toBe(false);
    const reclaim = itemOf(
      await T.buildVoucherReclaim({ voucher: await P.voucherPda(sponsor.address, 1n), loader: sponsor.address }),
    );
    expect(reclaim.trusted).toBe(true);
    expect(reclaim.text).toContain(`else to Brot's fee vault ${await feeVaultAddress()}`);
  });

  test("a cancel names the added prizes: back whole on a house campaign, Brot's part kept on a paid one", async () => {
    const canceller = await generateKeyPairSigner();
    const campaign = await P.campaignPda(7n);
    const cancel = await T.buildCreatorCancelCampaign({ canceller, campaign });
    expect(itemOf(cancel).text).toContain("and its Brot part too on a house campaign, kept by Brot otherwise");
    const prizes = { sponsorPrizeLamports: (17n * P.SOL) / 10n, sponsorBrotLamports: (3n * P.SOL) / 10n };
    const as = (origin: Origin) =>
      new Map([[campaign as string, { ...prizes, origin, creditUsed: false } as unknown as Campaign]]);
    const paid = "of the added prizes, 1.700000000 SOL goes back to their sponsors and Brot keeps its 0.300000000 SOL";
    expect(itemOf(cancel, as(Origin.Paid)).text).toContain(paid);
    const house = "the added prizes, 2.000000000 SOL, go back whole to their sponsors";
    expect(itemOf(cancel, as(Origin.House)).text).toContain(house);
  });
});

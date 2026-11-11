/**
 * Purpose: the second half of the Surfpool USDC cycle (Sprint 29b, ./usdc-cycle.ts): the winner's ATA frozen, so its
 *          payout moves into its escrow (refused without the escrow slots); the loser, the creator share with its
 *          co-creator, the fee and the prize settled and the campaign closed, nothing waiting on the frozen wallet;
 *          the release refused while frozen, then, thawed, every unit to the winner and the escrow's rent back to the
 *          fee vault, once; and the fee vault's USDC swept, every unit counted.
 * Version: 0.0.1
 * Sprint:  29b (USDC: the escrow, the co-creator's full split and a changeable mint)
 */
import type { Address, KeyPairSigner } from "@solana/kit";

import { escrowAddress, feeVaultAddress, feeVaultTokenAddress, splitShare, vaultTokenAddress } from "@brot/sdk/read";
import * as B from "@brot/sdk/tx";

import { account, expectOk, expectRefusal, send } from "../validator/rpc";
import * as U from "./usdc-world";

const { check, readCampaign, usd } = U;

/** What the first half leaves: the finalized campaign (NO won), its wallets and ATAs, and the units it counts. */
export type Settling = {
  w: U.UsdcWorld;
  campaign: Address;
  creator: KeyPairSigner;
  co: KeyPairSigner;
  yes: KeyPairSigner;
  no: KeyPairSigner;
  atas: Address[];
  tracked: (campaign: Address) => Promise<bigint>;
  before: bigint;
};

export async function settleReleaseSweep({ w, campaign, creator, co, yes, no, atas, tracked, before }: Settling) {
  const usdc = { mint: w.mint };
  const feeVault = await feeVaultAddress();
  const feeToken = await feeVaultTokenAddress(w.mint);
  // The NO baker's ATA frozen by USDC's freeze authority: refused without its escrow, paid into it with it.
  await U.setAtaState(w, no.address, 2);
  const settleNo = (escrow: boolean) => B.buildSettleEntry({ campaign, baker: no.address, usdc, escrow });
  expectRefusal(
    await send(w.rpc, w.admin, [await settleNo(false)]),
    "EscrowRequired",
    "a frozen ATA without its escrow",
  );
  const sol = await U.lamportsOf(w, feeVault);
  const paid = expectOk(await send(w.rpc, w.admin, [await settleNo(true)]), "settle_entry into the escrow");
  const settled = paid.events.find((e) => e.name === "EntrySettled")?.data as { amount: bigint };
  const escrow = await escrowAddress(campaign, no.address, w.mint);
  check(
    (await U.units(w, escrow)) === settled.amount && settled.amount > 300n * U.USD,
    `the winner's ${usd(settled.amount)} in its escrow ${escrow}`,
  );
  check(sol - (await U.lamportsOf(w, feeVault)) === 2_039_280n, "the fee vault advanced the escrow's rent");
  expectOk(
    await send(w.rpc, w.admin, [await B.buildSettleEntry({ campaign, baker: yes.address, usdc })]),
    "settle_entry (YES, nothing)",
  );
  const shared = expectOk(
    await send(w.rpc, w.admin, [
      await B.buildSettleCreatorShare({ campaign, creator: creator.address, coCreator: co.address, usdc }),
    ]),
    "settle_creator_share",
  );
  const share = (await readCampaign(w, campaign)).creatorShare;
  const parts = splitShare(share, 3_000);
  check(
    shared.events.some((e) => e.name === "CreatorShareSettled") && (await U.units(w, atas[1])) === parts.coCreator,
    `the co-creator's ${usd(parts.coCreator)} of the ${usd(share)} share`,
  );
  expectOk(await send(w.rpc, w.admin, [await B.buildCollectFee({ campaign, usdc })]), "collect_fee");
  expectOk(
    await send(w.rpc, w.admin, [await B.buildSettlePrize({ campaign, recipient: creator.address, usdc })]),
    "settle_prize",
  );
  const final = await readCampaign(w, campaign);
  const close = await B.buildCloseCampaign({ campaign, rentPayer: final.rentPayer, question: final.question, usdc });
  expectOk(await send(w.rpc, w.admin, [close]), "close_campaign");
  check(
    !(await account(w.rpc, campaign)) && !(await account(w.rpc, await vaultTokenAddress(campaign))),
    "the campaign and its token vault closed: nothing waits on the frozen wallet",
  );
  check((await tracked(campaign)) === before, "every unit accounted for after close (the escrow included)");

  // The release: refused while frozen; thawed, every unit to the winner's ATA, the rent back to the fee vault, once.
  const release = await B.buildEscrowRelease({ source: campaign, recipient: no.address, mint: w.mint });
  expectRefusal(await send(w.rpc, w.admin, [release]), "RecipientTokenUnusable", "a release to a frozen ATA");
  await U.setAtaState(w, no.address, 1);
  const ata = atas[3];
  const held = await U.units(w, ata);
  expectOk(await send(w.rpc, w.admin, [release]), "escrow_release");
  check(
    (await U.units(w, ata)) - held === settled.amount && !(await account(w.rpc, escrow)),
    `the winner paid ${usd(settled.amount)}, the escrow closed`,
  );
  check((await U.lamportsOf(w, feeVault)) === sol, "the escrow's rent back in the fee vault");
  expectRefusal(await send(w.rpc, w.admin, [release]), "TokenAccountMismatch", "a second release");

  // The sweep: Brot's USDC to the fee recipient's ATA.
  const fees = await U.units(w, feeToken);
  const recipient = await U.writeAta(w, w.admin.address, 0n);
  const swept = expectOk(
    await send(w.rpc, w.admin, [await B.buildSweepFees({ feeRecipient: w.admin.address, usdc })]),
    "sweep_fees (USDC)",
  );
  check(
    swept.events.some((e) => e.name === "TokenFeesSwept") && (await U.units(w, recipient)) === fees && fees > 0n,
    `Brot's ${usd(fees)} swept`,
  );
  check((await tracked(campaign)) + fees === before, "no unit made or lost across the whole cycle");
}

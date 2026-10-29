/**
 * Purpose: the real settle batch on a cluster (Sprint 05 DoD, "the real settle batch with self-CPI events and its
 *          compute cost", T3, C7): a free house burn campaign (the house opener's since Sprint 25), twelve bakers (YES
 *          and NO), YES from the burned mint, the joins tallied, a team key's confirmation, then ONE transaction of
 *          twelve `settle_entry` instructions, each baker's gain checked against the SDK's `entryPayout`, its compute
 *          units and wire size printed; then the fee with the house share, the prize flag, the close and the sweep.
 * Version: 0.1.2 (Sprint 29b: the sweep only above the escrows' rent floor, refused below it)
 * Sprint:  05 (SDK and the devnet cycle); 25; 29b
 *
 *   bun run scripts/devnet-settle-batch.ts                      # a local offline surfnet (default)
 *   bun run scripts/devnet-settle-batch.ts -- --cluster devnet  # devnet: DEVNET_WALLET pays, HOUSE_KEYPAIR opens,
 *                                                               # TEAM_KEYPAIR confirms
 *
 * On devnet the bakers are wallets derived from DEVNET_WALLET (`batch-baker-<n>`), so a rerun reuses them. Each needs
 * the 0.01 SOL entry plus the Entry's and the Join's rents (about 0.0042 SOL since the v2 layouts), which settlement
 * pays back, and stays rent-exempt itself.
 */
import { type Address, type KeyPairSigner } from "@solana/kit";

import {
  ACCOUNT_LEN,
  ESCROW_RENT_FLOOR,
  ReaderKind,
  Side,
  campaignAddress,
  decodeCampaign,
  decodeEntry,
  entryAddress,
  entryPayout,
  feeVaultAddress,
} from "@brot/sdk/read";
import {
  buildCloseCampaign,
  buildCollectFee,
  buildHouseOpenCampaign,
  buildSettleEntry,
  buildSettlePrize,
  buildSweepFees,
  randomCampaignId,
} from "@brot/sdk/tx";

import { check, openSession, SOL, sol, step, type Session } from "./devnet";
import { burnMint, joinAtEstimate } from "./validator/cycle-open";
import { resolveAndConfirm } from "./validator/cycle-settle";
import { account, balance, clock, expectOk, expectRefusal, rentFor, send } from "./validator/rpc";
import { burnIx } from "./validator/spl-token";

const BAKERS = 12;
/** The minimum entry (P-5), the cheapest stake that still makes a real pot. */
const ENTRY = 10_000_000n;
const SUPPLY = 1_000_000n;
/** At the minimum distance below the supply (1%), as in the smoke. */
const TARGET = 990_000n;
const DAY = 86_400n;

/** A free house campaign by the house opener: no prize; its share is Brot's; the opener pays the three rents. */
async function openHouseBurnCampaign(s: Session, opener: KeyPairSigner, mint: Address): Promise<Address> {
  const config = await s.config();
  const now = (await clock(s.rpc)).unixTimestamp;
  const args = {
    id: randomCampaignId(),
    kind: ReaderKind.SupplyAtMost,
    target: TARGET,
    deadlineAt: now + 3n * DAY + 3_600n,
    expectedParamsVersion: config.paramsVersion,
  };
  const questionGridSecs = config.schedule.questionDeadlineGridSecs;
  const ix = await buildHouseOpenCampaign({ opener, args, metricAccount: mint, questionGridSecs });
  const sent = expectOk(await send(s.rpc, opener, [ix]), "open");
  const campaign = await campaignAddress(args.id);
  check(sent.events[0]?.name === "CampaignOpened", `house campaign ${args.id} at ${campaign}`);
  return campaign;
}

/** One transaction of `settle_entry` for every baker; each gain is the SDK's payout plus the Entry's rent. */
async function settleBatch(s: Session, campaign: Address, bakers: KeyPairSigner[]) {
  const c = decodeCampaign((await account(s.rpc, campaign))!);
  const rule = {
    mode: c.settleMode,
    winning: Side.Yes,
    winningTotal: c.winningTotal,
    distributable: c.distributable,
    oneSidedFeeBps: c.oneSidedFeeBps,
  };
  const expected: bigint[] = [];
  const ixs = [];
  for (const baker of bakers) {
    const held = (await account(s.rpc, await entryAddress(campaign, baker.address)))!;
    const e = decodeEntry(held);
    const amounts = { yes: e.amountYes, no: e.amountNo, lateYes: e.lateYes, lateNo: e.lateNo };
    expected.push(entryPayout(rule, amounts, e.isFirst).amount + held.lamports);
    ixs.push(await buildSettleEntry({ campaign, baker: baker.address }));
  }
  const before = await Promise.all(bakers.map((b) => balance(s.rpc, b.address)));
  const sent = expectOk(await send(s.rpc, s.payer, ixs), "the settle batch");
  const after = await Promise.all(bakers.map((b) => balance(s.rpc, b.address)));
  const settled = sent.events.filter((e) => e.name === "EntrySettled").length;
  check(settled === bakers.length, `${settled} EntrySettled events in one transaction, each by self-CPI`);
  const right = bakers.filter((_, i) => after[i]! - before[i]! === expected[i]).length;
  check(right === bakers.length, `${right} of ${bakers.length} bakers paid the SDK's entryPayout + the Entry's rent`);
  const perEntry = sent.computeUnits / BigInt(bakers.length);
  console.log(
    `  batch: ${bakers.length} settle_entry, ${sent.computeUnits} CU (${perEntry} per entry), ${sent.wireBytes} of 1232 bytes, ${sent.signature}`,
  );
  return sent;
}

async function main() {
  const s = await openSession(import.meta.path);
  try {
    // Sprint 25: the house opener opens and the team key confirms; no team key judges a campaign it opened.
    const opener = s.opener;
    if (!opener) throw new Error("HOUSE_KEYPAIR is not set: the house opener's key opens the batch's campaign");
    step(`the house opener, the team key and ${BAKERS} bakers (${s.cluster})`);
    await s.fund(s.team.address, SOL / 50n);
    await s.fund(opener.address, SOL / 20n);
    const bakers: KeyPairSigner[] = [];
    for (let i = 0; i < BAKERS; i++) bakers.push(await s.wallet(`batch-baker-${i}`));
    // The entry, the Entry's and the Join's rents, the fee, and what keeps the wallet itself rent-exempt.
    const rents = await Promise.all([ACCOUNT_LEN.entry, ACCOUNT_LEN.join, 0].map((len) => rentFor(s.rpc, len)));
    const need = ENTRY + rents.reduce((sum, rent) => sum + rent, 0n) + 10_000n;
    for (const baker of bakers) await s.fund(baker.address, need);
    const config = await s.config();
    check(!bakers.some((b) => config.team.includes(b.address)), "no baker is a team key");

    step("a free house burn campaign on a fresh mint");
    const { mint, holding } = await burnMint(s, s.team, SUPPLY);
    const campaign = await openHouseBurnCampaign(s, opener, mint);

    step(`${BAKERS} bakers join, YES and NO in turn, each at its SDK estimate`);
    for (const [i, baker] of bakers.entries()) {
      await joinAtEstimate(s, baker, campaign, mint, i % 2 === 0 ? Side.Yes : Side.No, ENTRY);
    }

    step("the supply burned to the target; YES; the joins tallied; the team confirms");
    expectOk(await send(s.rpc, s.payer, [burnIx(holding, mint, s.team, SUPPLY - TARGET)]), "burn");
    await resolveAndConfirm(s, campaign, mint, bakers);

    step(`one transaction of ${BAKERS} settle_entry instructions`);
    const sent = await settleBatch(s, campaign, bakers);

    step("the fee with the house share, the prize flag, the close and the sweep");
    expectOk(await send(s.rpc, s.payer, [await buildCollectFee({ campaign })]), "collect_fee");
    expectOk(await send(s.rpc, s.payer, [await buildSettlePrize({ campaign, recipient: opener.address })]), "prize");
    const { question } = decodeCampaign((await account(s.rpc, campaign))!);
    const close = await buildCloseCampaign({ campaign, rentPayer: opener.address, question });
    expectOk(await send(s.rpc, s.payer, [close]), "close");
    check(!(await account(s.rpc, campaign)), "the campaign is closed, its rents back to the house opener");
    const recipient = (await s.config()).feeRecipient;
    // Sprint 29b: the SOL sweep leaves the escrows' rent floor; below it the program answers NothingToSweep.
    const above = (await balance(s.rpc, await feeVaultAddress())) - (await rentFor(s.rpc, 0)) - ESCROW_RENT_FLOOR;
    const sweep = await send(s.rpc, s.payer, [await buildSweepFees({ feeRecipient: recipient })]);
    if (above > 0n) check(!!expectOk(sweep, "sweep_fees"), `the fees above the floor swept to ${recipient}`);
    else check(!!expectRefusal(sweep, "NothingToSweep", "sweep_fees"), "no sweep below the escrows' rent floor");
    console.log(`\nsettle batch on ${s.cluster}: ${BAKERS} entries, ${sent.computeUnits} CU, ${sent.wireBytes} bytes`);
    console.log(`payer left with ${sol(await balance(s.rpc, s.payer.address))}`);
  } finally {
    s.stop();
  }
}

main().catch((error) => {
  console.error(`\nsettle batch FAILED: ${error instanceof Error ? error.message : error}`);
  process.exit(1);
});

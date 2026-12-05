/**
 * Purpose: the regression proof's way to the end of a resolved campaign, from wherever it stands (QUESTION-FORMATS-SPEC
 *          1.0.2 section 15; Sprint 45's fix round, coordinator M-1, red team M-3): in review or contested, every baker's
 *          joins tallied and `finalize_campaign` once the review or the contest has lapsed; then, from `Settling` or
 *          `Settled`, each entry that still exists, the creator share, `collect_fee`, `settle_prize`, the sealed fees and
 *          the added prizes not yet settled, `close_campaign`, and both sweeps. A USDC payout held for a payee with no
 *          token account (`PayoutReserved`) is paid once that account exists in both worlds. Each step goes through
 *          `regression-v5-kit.ts`'s `step`. The campaign's entries, sealed fees and prizes are found among the tracked
 *          accounts, so the captured and the synthetic layers share it.
 * Version: 0.1.0
 * Sprint:  45 (the fix round)
 */
import { getAddressDecoder, type Address, type Instruction } from "@solana/kit";

import {
  Currency,
  decodeCampaign,
  decodeEntry,
  decodeGlobalConfig,
  decodePrizeSponsor,
  decodeSealedFee,
  Outcome,
  PROGRAM_ID,
  ReaderKind,
  Status,
  configAddress,
  vaultTokenAddress,
} from "@brot/sdk/read";
import {
  ataAddress,
  buildCloseCampaign,
  buildCollectFee,
  buildFinalizeCampaign,
  buildSettleCreatorShare,
  buildSettleEntry,
  buildSettlePrize,
  buildSettleSealedFee,
  buildSettleSponsorPrize,
  buildSweepFees,
  buildTallyLateJoins,
} from "@brot/sdk/tx";

import { accountBytes, both, clockAt, exists, now, step, stepOk, type Pair } from "./regression-v5-kit";
import { setTokenAccount } from "./usdc-kit";

const ZERO = "11111111111111111111111111111111";
const HOUR = 3_600n;
const TAG = { entry: 3, sealedFee: 6, prizeSponsor: 9 };

const raw = (p: Pair, address: string) => {
  const a = accountBytes(p, address);
  if (!a.exists) throw new Error(`${address} does not exist`);
  return { owner: PROGRAM_ID, data: new Uint8Array(a.data) };
};
export const readCampaign = (p: Pair, campaign: Address) => decodeCampaign(raw(p, campaign));

/** The program's accounts of `tag` among the tracked ones that name `campaign`, decoded. */
function owned<T extends { campaign: Address }>(p: Pair, tag: number, campaign: Address, decode: (r: any) => T) {
  return [...p.tracked]
    .map((address) => ({ address, a: accountBytes(p, address) }))
    .filter(({ a }) => a.exists && a.programAddress === PROGRAM_ID && a.data.length > 0 && a.data[0] === tag)
    .map(({ address }) => decode(raw(p, address)))
    .filter((value) => value.campaign === campaign);
}

/** The mint of a USDC campaign: its token vault's. */
export async function mintOf(p: Pair, campaign: Address): Promise<Address | undefined> {
  if (readCampaign(p, campaign).currency !== Currency.Usdc) return undefined;
  const vault = accountBytes(p, await vaultTokenAddress(campaign));
  return vault.exists ? getAddressDecoder().decode(new Uint8Array(vault.data).subarray(0, 32)) : undefined;
}

/** A payout, sent again once each payee has a token account when the first was held for lack of one. */
async function payout(p: Pair, label: string, build: () => Promise<Instruction>, payees: Address[], mint?: Address) {
  const sent = await stepOk(p, label, await build());
  if (!mint || !sent.events.some((e) => e.name === "PayoutReserved")) return [label];
  for (const payee of payees) {
    const ata = await ataAddress(payee, mint);
    if (!exists(p, ata)) both(p, (client) => setTokenAccount(client, ata, mint, payee, 0n));
  }
  const again = await stepOk(p, `${label} (its account opened)`, await build());
  if (again.events.some((e) => e.name === "PayoutReserved")) throw new Error(`${label}: still held`);
  return [label, `${label}, paid`];
}

/** Tallies every baker's joins not yet tallied (a price YES once its proof is over 60 s old, as the keeper waits). */
export async function tallyAll(p: Pair, campaign: Address): Promise<string[]> {
  const trace: string[] = [];
  const k = readCampaign(p, campaign);
  const final = k.publishTime + 61n;
  if (k.outcome === Outcome.Yes && k.kind === ReaderKind.PriceTouch && now(p) < final) clockAt(p, final);
  for (const e of owned(p, TAG.entry, campaign, decodeEntry)) {
    if (e.joinsTallied >= e.joinCount) continue;
    const ix = await buildTallyLateJoins({ campaign, baker: e.baker, from: e.joinsTallied, to: e.joinCount });
    await stepOk(p, `tally_late_joins ${e.baker}`, ix);
    trace.push(`tally_late_joins ${e.joinCount - e.joinsTallied}`);
  }
  return trace;
}

/** Tallies every baker and finalizes once the review (or the contest) has lapsed; nothing once finalized. */
export async function tallyAndFinalize(p: Pair, campaign: Address): Promise<string[]> {
  const k = readCampaign(p, campaign);
  if (k.status === Status.Open) throw new Error(`${campaign}: still open; resolve it first`);
  if (k.status !== Status.InReview && k.status !== Status.Contested) return [];
  const trace = await tallyAll(p, campaign);
  // A contest lapses at stage 2's end, or 48 hours after stage 1's when nobody re-read it (`contest_rules.rs`).
  const lapse = k.status === Status.Contested ? k.contestEndsAt + 48n * HOUR : k.reviewEndsAt;
  if (now(p) <= lapse) clockAt(p, lapse + 1n);
  await stepOk(p, "finalize_campaign", await buildFinalizeCampaign({ campaign }));
  trace.push(`finalize_campaign: mode ${readCampaign(p, campaign).settleMode}`);
  return trace;
}

/** From a resolved campaign to its close and both sweeps; returns the steps taken. */
export async function finish(p: Pair, campaign: Address): Promise<string[]> {
  const trace = await tallyAndFinalize(p, campaign);
  const mint = await mintOf(p, campaign);
  const usdc = mint ? { mint } : undefined;
  const k = readCampaign(p, campaign);
  for (const e of owned(p, TAG.entry, campaign, decodeEntry)) {
    const build = () => buildSettleEntry({ campaign, baker: e.baker, usdc });
    trace.push(...(await payout(p, `settle_entry ${e.baker}`, build, [e.baker], mint)));
  }
  if (!k.creatorShareSettled) {
    const co = k.coCreator === ZERO ? undefined : k.coCreator;
    const build = () => buildSettleCreatorShare({ campaign, creator: k.creator, coCreator: co, usdc });
    trace.push(...(await payout(p, "settle_creator_share", build, co ? [k.creator, co] : [k.creator], mint)));
  }
  if (!k.feeCollected) {
    await stepOk(p, "collect_fee", await buildCollectFee({ campaign, usdc }));
    trace.push("collect_fee");
  }
  if (!k.prizeSettled) {
    const prize = () => buildSettlePrize({ campaign, recipient: k.creator, usdc });
    trace.push(...(await payout(p, "settle_prize", prize, [k.creator], mint)));
  }
  for (const s of owned(p, TAG.sealedFee, campaign, decodeSealedFee)) {
    const build = () => buildSettleSealedFee({ campaign, sponsor: s.sponsor, usdc });
    trace.push(...(await payout(p, `settle_sealed_fee ${s.sponsor}`, build, [s.sponsor], mint)));
  }
  for (const s of owned(p, TAG.prizeSponsor, campaign, decodePrizeSponsor).filter((s) => !s.settled)) {
    const build = () => buildSettleSponsorPrize({ campaign, sponsor: s.sponsor, usdc });
    trace.push(...(await payout(p, `settle_sponsor_prize ${s.sponsor}`, build, [s.sponsor], mint)));
  }
  const close = await buildCloseCampaign({ campaign, rentPayer: k.rentPayer, question: k.question, usdc });
  await stepOk(p, "close_campaign", close);
  if (exists(p, campaign)) throw new Error("close_campaign left the campaign open");
  trace.push("close_campaign");
  return [...trace, ...(await sweep(p, mint))];
}

/** Both sweeps: the fee vault's SOL, and for a USDC campaign its mint's units (the recipient's token account opened). */
export async function sweep(p: Pair, mint?: Address): Promise<string[]> {
  const feeRecipient = decodeGlobalConfig(raw(p, await configAddress())).feeRecipient;
  const trace = [`sweep_fees: ${(await step(p, "sweep_fees", await buildSweepFees({ feeRecipient }))).ok}`];
  if (!mint) return trace;
  const ata = await ataAddress(feeRecipient, mint);
  if (!exists(p, ata)) both(p, (client) => setTokenAccount(client, ata, mint, feeRecipient, 0n));
  const sent = await step(p, "sweep_fees (USDC)", await buildSweepFees({ feeRecipient, usdc: { mint } }));
  return [...trace, `sweep_fees (USDC): ${sent.ok}`];
}

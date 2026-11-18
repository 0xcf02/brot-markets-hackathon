/**
 * Purpose: drives one captured campaign to its end on both worlds of the regression proof (QUESTION-FORMATS-SPEC 1.0.2
 *          section 15): past the deadline, `resolve_campaign` on its captured metric account (scenario "captured": the
 *          reader's own answer, a stale feed for a campaign due after the capture) or on that account with its publish
 *          time moved just past the deadline (scenario "after": the reader's NO), every baker's joins tallied, the
 *          review left to lapse and `finalize_campaign`, each entry settled, the creator share, `collect_fee`,
 *          `settle_prize`, the sealed fees and added prizes, `close_campaign` and both sweeps. A USDC payout held for a
 *          payee with no account (`PayoutReserved`) is paid once that account exists in both worlds. Every step goes
 *          through `regression-v5-kit.ts`'s `step`, which compares the two worlds after it.
 * Version: 0.1.0
 * Sprint:  45 (the regression proof)
 */
import { getAddressDecoder, type Address, type Instruction } from "@solana/kit";

import {
  Currency,
  decodeCampaign,
  decodeEntry,
  decodePrizeSponsor,
  decodeSealedFee,
  decodeGlobalConfig,
  PROGRAM_ID,
  vaultTokenAddress,
} from "@brot/sdk/read";
import {
  ataAddress,
  buildCloseCampaign,
  buildCollectFee,
  buildFinalizeCampaign,
  buildResolveCampaign,
  buildSettleCreatorShare,
  buildSettleEntry,
  buildSettlePrize,
  buildSettleSealedFee,
  buildSettleSponsorPrize,
  buildSweepFees,
  buildTallyLateJoins,
} from "@brot/sdk/tx";

import { accountBytes, both, clockAt, step, stepOk, type Capture, type Pair } from "./regression-v5-kit";
import { PRICE_OFFSETS } from "./setup";
import { setTokenAccount } from "./usdc-kit";

export type Scenario = "captured" | "after";

const program = (p: Pair, address: string) => {
  const a = accountBytes(p, address);
  if (!a.exists) throw new Error(`${address} does not exist`);
  return { owner: PROGRAM_ID, data: new Uint8Array(a.data) };
};
const now = (p: Pair) => p.deployed.client.svm.getClock().unixTimestamp;
const exists = (p: Pair, address: string) => accountBytes(p, address).exists;

/** The captured accounts of `role` that belong to `campaign`, decoded by `decode` (whose `campaign` names it). */
function owned<T extends { campaign: Address }>(
  c: Capture,
  p: Pair,
  role: string,
  campaign: string,
  decode: (account: ReturnType<typeof program>) => T,
) {
  return Object.entries(c.accounts)
    .filter(([, e]) => e.role === role)
    .map(([address]) => ({ address, value: decode(program(p, address)) }))
    .filter(({ value }) => value.campaign === campaign);
}

/** A payout: sent once; when it is held for a payee with no token account, that account is opened in both worlds and
 * the payout sent again, which must then pay. */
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

/** Drives `campaign` to `close_campaign` and both sweeps on both worlds; returns the steps taken, in order. */
export async function drive(c: Capture, p: Pair, campaign: Address, scenario: Scenario): Promise<string[]> {
  const read = () => decodeCampaign(program(p, campaign));
  const trace: string[] = [];
  let k = read();
  const vaultToken = k.currency === Currency.Usdc ? accountBytes(p, await vaultTokenAddress(campaign)) : null;
  const mint = vaultToken?.exists
    ? getAddressDecoder().decode(new Uint8Array(vaultToken.data).subarray(0, 32))
    : undefined;
  const usdc = mint ? { mint } : undefined;

  clockAt(p, now(p) > k.deadlineAt + 61n ? now(p) : k.deadlineAt + 61n);
  if (scenario === "after") {
    const publishTime = k.deadlineAt + 30n;
    both(p, (client) => {
      const metric = client.svm.getAccount(k.metricAccount);
      if (!metric.exists) throw new Error("no metric account");
      const data = new Uint8Array(metric.data);
      new DataView(data.buffer).setBigInt64(PRICE_OFFSETS.publishTime, publishTime, true);
      client.svm.setAccount({ ...metric, address: k.metricAccount, data });
    });
  }
  await stepOk(p, "resolve_campaign", buildResolveCampaign({ campaign, metricAccount: k.metricAccount }));
  trace.push(`resolve_campaign: outcome ${read().outcome}, void reason ${read().voidReason}`);

  const entries = owned(c, p, "entry", campaign, decodeEntry);
  for (const { value: e } of entries) {
    if (e.joinsTallied >= e.joinCount) continue;
    const ix = await buildTallyLateJoins({ campaign, baker: e.baker, from: e.joinsTallied, to: e.joinCount });
    await stepOk(p, `tally_late_joins ${e.baker}`, ix);
    trace.push(`tally_late_joins ${e.joinCount - e.joinsTallied}`);
  }
  clockAt(p, read().reviewEndsAt + 1n);
  await stepOk(p, "finalize_campaign", await buildFinalizeCampaign({ campaign }));
  k = read();
  trace.push(`finalize_campaign: mode ${k.settleMode}`);

  for (const { value: e } of entries) {
    const build = () => buildSettleEntry({ campaign, baker: e.baker, usdc });
    trace.push(...(await payout(p, `settle_entry ${e.baker}`, build, [e.baker], mint)));
  }
  if (k.creatorShare > 0n && !k.creatorShareSettled) {
    const co = k.coCreator === "11111111111111111111111111111111" ? undefined : k.coCreator;
    const build = () => buildSettleCreatorShare({ campaign, creator: k.creator, coCreator: co, usdc });
    trace.push(...(await payout(p, "settle_creator_share", build, co ? [k.creator, co] : [k.creator], mint)));
  }
  await stepOk(p, "collect_fee", await buildCollectFee({ campaign, usdc }));
  trace.push("collect_fee");
  const prize = () => buildSettlePrize({ campaign, recipient: k.creator, usdc });
  trace.push(...(await payout(p, "settle_prize", prize, [k.creator], mint)));
  for (const { value: s } of owned(c, p, "sealed-fee", campaign, decodeSealedFee)) {
    const build = () => buildSettleSealedFee({ campaign, sponsor: s.sponsor, usdc });
    trace.push(...(await payout(p, `settle_sealed_fee ${s.sponsor}`, build, [s.sponsor], mint)));
  }
  for (const { value: s } of owned(c, p, "prize-sponsor", campaign, decodePrizeSponsor)) {
    const build = () => buildSettleSponsorPrize({ campaign, sponsor: s.sponsor, usdc });
    trace.push(...(await payout(p, `settle_sponsor_prize ${s.sponsor}`, build, [s.sponsor], mint)));
  }
  const close = await buildCloseCampaign({ campaign, rentPayer: k.rentPayer, question: k.question, usdc });
  await stepOk(p, "close_campaign", close);
  if (exists(p, campaign)) throw new Error("close_campaign left the campaign open");
  trace.push("close_campaign");

  const config = Object.entries(c.accounts).find(([, e]) => e.role === "config")![0];
  const feeRecipient = decodeGlobalConfig(program(p, config)).feeRecipient;
  await step(p, "sweep_fees", await buildSweepFees({ feeRecipient }));
  trace.push("sweep_fees");
  if (mint) {
    const ata = await ataAddress(feeRecipient, mint);
    if (!exists(p, ata)) both(p, (client) => setTokenAccount(client, ata, mint, feeRecipient, 0n));
    await step(p, "sweep_fees (USDC)", await buildSweepFees({ feeRecipient, usdc }));
    trace.push("sweep_fees (USDC)");
  }
  return trace;
}

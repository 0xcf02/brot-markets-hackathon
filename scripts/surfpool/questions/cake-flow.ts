/**
 * Purpose: a kind 19 campaign's steps on the surfnet (Sprint 56, lane qp; QUESTION-FORMATS-SPEC 4.1, 5.2 and 6.3), through the
 *          SDK's builders as the site and the keeper build them: `cake_create` and the opening in ONE transaction by a paying
 *          wallet (the marker from the SDK's own question key), `cake_record` (baselines and measures with price proofs or a
 *          stake pool), `cake_resolve` and then `resolve_campaign` on the Cake. The pay-out and the Cake's release are
 *          ./campaign-pay.ts's.
 * Version: 0.1.0
 * Sprint:  56 (lane qp, Part A)
 */
import type { Address, Instruction, KeyPairSigner } from "@solana/kit";

import {
  cakeAddress,
  cakeContentHash,
  decodeCake,
  expandedContent,
  storedSubjects,
  Tier,
  type Cake,
  type CakeQuestion,
} from "@brot/sdk/read";
import * as B from "@brot/sdk/tx";

import * as P from "../../../tests/brot/program";
import { account, expectOk, send, type Sent } from "../../validator/rpc";
import { readConfigOf } from "../switches-world";
import { chargedSend, openingRents, quoteOf } from "./facts";
import * as M from "./mutant";
import { fresh } from "./prices";
import type { Cx } from "./campaign-flow";
import { nowOf, SOL, USD, wallet } from "./world";

const ZERO32 = new Uint8Array(32);

/** `cake_create` and the opening of kind 19 for `q` in one transaction signed by a fresh creator; the result is not checked. */
export async function openCakeCampaign(
  cx: Cx,
  q: CakeQuestion,
  label: string,
  o: { ask?: Partial<B.CakeAsk>; house?: boolean; operators?: Address[] } = {},
) {
  const { w } = cx;
  // A house opening is free and by the house opener (a role key of the config); any other is a paying wallet.
  const creator = o.house ? w.houseOpener : await wallet(w, 50n, cx.usdc ? 2_000n * USD : undefined);
  await fresh(w);
  const config = await readConfigOf(w.rpc);
  const currency = cx.usdc ? 1 : 0;
  const question = { ...q, currency };
  const counts = { format: q.format, subjectCount: q.subjects.length, answerCount: q.answerCount ?? 2 };
  const hash = cakeContentHash(counts, expandedContent(question, await nowOf(w)), storedSubjects(question, "devnet"));
  const id = B.randomCampaignId();
  const campaign = await P.campaignPda(id);
  const cake = await cakeAddress(campaign);
  const args = {
    ...{ id, tier: Tier.Loaf, kind: 19, direction: P.Direction.Above, feedId: ZERO32, target: 0n, epoch: 0n },
    ...{ deadlineAt: q.deadlineAt, maxLamports: cx.usdc ? 500n * USD : 100n * SOL, currency },
    ...{ expectedParamsVersion: config.paramsVersion, contentHash: hash },
  };
  const create = await B.buildCakeCreate({
    payer: creator,
    campaign,
    ask: { ...question, ...o.ask } as B.CakeAsk,
    operators: o.operators,
  });
  const usdc = cx.usdc ? { mint: w.mint } : undefined;
  const open = o.house
    ? await B.buildHouseOpenCampaign({
        opener: creator,
        args: { ...args, tier: undefined } as never,
        metricAccount: cake,
        questionGridSecs: config.schedule.questionDeadlineGridSecs,
        usdc,
      })
    : await B.buildOpenCampaign({
        creator,
        args,
        metricAccount: cake,
        questionGridSecs: config.schedule.questionDeadlineGridSecs,
        usdc,
      });
  /** `cake_create` and the opening in one transaction, the debit asserted: the price (none for the house), the rents of the Cake too, the fee. */
  const sendOpening = async () => {
    const quote = await quoteOf(cx, config, o.house === true);
    const rents = await openingRents(cx, { pot: false, cake: true });
    const owes = cx.usdc ? { sol: rents, usdc: quote.paid } : { sol: rents + quote.paid, usdc: 0n };
    const sent = await chargedSend(cx, creator, [create, open], owes, `${label}: the opening`);
    if (sent.ok) cx.facts.opens.set(campaign, { owner: campaign, house: o.house === true, quote });
    if (sent.ok) await M.feerate(w.rpc, campaign, false);
    return sent;
  };
  return { creator, campaign, cake, send: sendOpening, label };
}

export const readCake = async (cx: Cx, cake: Address): Promise<Cake> => decodeCake((await account(cx.w.rpc, cake))!);

/** `cake_record` of `what` for the subjects in `subjects`, one proof or pool each, by the keeper's wallet. */
export async function record(
  cx: Cx,
  owner: Address,
  what: "baseline" | "measure",
  subjects: number[],
  accounts: Address[],
): Promise<Sent> {
  const ix = await B.buildCakeRecord({ owner, what, subjects, accounts });
  return send(cx.w.rpc, cx.keeper, [ix]);
}

/** `cake_resolve` then `resolve_campaign` on the Cake, each by the keeper's wallet; returns the Cake read after. */
export async function resolveCake(cx: Cx, campaign: Address, cake: Address) {
  const ix: Instruction = await B.buildCakeResolve({ owner: campaign });
  expectOk(await send(cx.w.rpc, cx.keeper, [ix]), "cake_resolve");
  const resolved = await readCake(cx, cake);
  expectOk(
    await send(cx.w.rpc, cx.keeper, [B.buildResolveCampaign({ campaign, metricAccount: cake })]),
    "resolve_campaign",
  );
  return resolved;
}

export type Signer = KeyPairSigner;

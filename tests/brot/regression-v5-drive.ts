/**
 * Purpose: the captured layer's drive (QUESTION-FORMATS-SPEC 1.0.2 section 15; Sprint 45's fix round, coordinator M-1):
 *          any campaign the capture holds, whatever its status and kind, driven from where it stands to its close on
 *          both worlds. An open one is resolved first:
 *          - kind 0: past the deadline on its captured sponsored account ("captured": the reader's own answer), or with
 *            that price account's publish time moved just after the deadline ("after": the reader's NO);
 *          - kind 8: "captured" past its 24-hour grace with no first update (the reader's `StaleFeed`), or "after" with a
 *            first update after the deadline posted at a fresh address, a copy of its captured price account;
 *          - kinds 1 to 7: "captured" only, through a resolution their captured accounts allow, a day and then a week
 *            after the deadline (and past the measured epoch); a refusal on both binaries then fails the test by name.
 *          No Pyth offset is ever written into an account that is not a Pyth price account. The rest is `finish`.
 * Version: 0.2.0 (Sprint 45's fix round: from any status, kinds 0 to 8; 0.1.0, open kind 0 only)
 * Sprint:  45 (the regression proof)
 */
import { generateKeyPairSigner, type Address } from "@solana/kit";

import { ReaderKind, Status } from "@brot/sdk/read";
import { buildResolveCampaign } from "@brot/sdk/tx";

import * as P from "./program";
import { finish, readCampaign } from "./regression-v5-finish";
import { accountBytes, both, clockAt, now, step, stepOk, type Pair } from "./regression-v5-kit";
import { PRICE_OFFSETS } from "./setup";

export type Scenario = "captured" | "after";
const DAY = 86_400n;
/** Kind 8's grace: with no first update this long after the deadline, anyone records `StaleFeed` (`constants/close.rs`). */
const CLOSE_GRACE_SECONDS = 86_400n;

/** The scenarios a captured campaign is driven through: "after" for an open price campaign only. */
export const scenariosOf = (kind: number, status: number): Scenario[] =>
  status === Status.Open && (kind === ReaderKind.PriceTouch || kind === ReaderKind.PriceAtClose)
    ? ["captured", "after"]
    : ["captured"];

/** A copy of the price account at `from`, its publish times moved, written at `to` in both worlds. */
function priceCopy(p: Pair, from: Address, to: Address, publishTime: bigint, prevPublishTime?: bigint) {
  both(p, (client) => {
    const account = client.svm.getAccount(from);
    if (!account.exists || account.programAddress !== P.PYTH_RECEIVER_ID)
      throw new Error(`${from}: not a price account`);
    const data = new Uint8Array(account.data);
    const view = new DataView(data.buffer);
    view.setBigInt64(PRICE_OFFSETS.publishTime, publishTime, true);
    if (prevPublishTime !== undefined) view.setBigInt64(PRICE_OFFSETS.publishTime + 8, prevPublishTime, true);
    client.svm.setAccount({ ...account, address: to, data });
  });
}

const at = (p: Pair, unix: bigint) => clockAt(p, now(p) > unix ? now(p) : unix);

/** Resolves an open captured campaign as `scenario` says; returns what it recorded. */
async function resolveOpen(p: Pair, campaign: Address, scenario: Scenario): Promise<string> {
  const k = readCampaign(p, campaign);
  const metricAccount = k.metricAccount;
  if (k.kind === ReaderKind.PriceTouch) {
    at(p, k.deadlineAt + 61n);
    if (scenario === "after") priceCopy(p, metricAccount, metricAccount, k.deadlineAt + 30n);
    await stepOk(p, "resolve_campaign", buildResolveCampaign({ campaign, metricAccount }));
  } else if (k.kind === ReaderKind.PriceAtClose) {
    if (scenario === "after") {
      const proof = (await generateKeyPairSigner()).address;
      priceCopy(p, metricAccount, proof, k.deadlineAt + 1n, k.deadlineAt - 1n);
      at(p, k.deadlineAt + 30n);
      await stepOk(p, "resolve_campaign", buildResolveCampaign({ campaign, metricAccount, proofAccount: proof }));
    } else {
      at(p, k.deadlineAt + CLOSE_GRACE_SECONDS + 1n);
      const ix = buildResolveCampaign({ campaign, metricAccount, proofAccount: P.PROGRAM_ID as Address });
      await stepOk(p, "resolve_campaign", ix);
    }
  } else {
    if (scenario !== "captured") throw new Error(`kind ${k.kind}: no "${scenario}" scenario yet`);
    await resolveOther(p, campaign, k.deadlineAt, k.epoch);
  }
  const r = readCampaign(p, campaign);
  return `resolve_campaign: outcome ${r.outcome}, void reason ${r.voidReason}`;
}

/** Kinds 1 to 7 on their captured accounts: a day past the deadline, then a week, each past the measured epoch. */
async function resolveOther(p: Pair, campaign: Address, deadline: bigint, epoch: bigint) {
  let refusal = "";
  for (const after of [DAY, 7n * DAY]) {
    at(p, deadline + after);
    both(p, (client) => {
      const clock = client.svm.getClock();
      if (clock.epoch <= epoch) clock.epoch = epoch + 1n;
      client.svm.setClock(clock);
    });
    const sent = await step(
      p,
      "resolve_campaign",
      buildResolveCampaign({ campaign, metricAccount: metricOf(p, campaign) }),
    );
    if (sent.ok) return;
    refusal = String(sent.code ?? sent.error);
  }
  throw new Error(`${campaign}: its captured accounts allow no resolution (${refusal}); extend the drive for its kind`);
}

const metricOf = (p: Pair, campaign: Address) => readCampaign(p, campaign).metricAccount;

/** Drives a captured campaign from where it stands to its close and both sweeps; returns the steps taken. */
export async function driveCaptured(p: Pair, campaign: Address, scenario: Scenario): Promise<string[]> {
  if (!accountBytes(p, campaign).exists) throw new Error(`${campaign}: not in the capture`);
  const status = readCampaign(p, campaign).status;
  if (status !== Status.Open && scenario !== "captured") throw new Error(`status ${status}: "captured" only`);
  const first =
    status === Status.Open ? await resolveOpen(p, campaign, scenario) : `from status ${status}, no resolution`;
  return [first, ...(await finish(p, campaign))];
}

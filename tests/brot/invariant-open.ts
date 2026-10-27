/**
 * Purpose: the randomized test's paid opening (the Loaf's 15% fee and the prize) with its question marker and the
 *          `DuplicateQuestion` the model predicts while a marker lives (I19), and a join on either side, each with its
 *          expected refusal and changes. The free openings (a house's, a credit's) and a team key's refused paid one are
 *          in invariant-free.ts since Sprint 25; the pause in invariant-ops.ts.
 * Version: 0.3.1 (Sprint 27: a join's USD value; 0.3.0, Sprint 25: a team key no longer opens here, the free openings
 *          moved out; 0.2.0, Sprint 24: the Loaf tier, the question marker and its rent, the duplicate question)
 * Sprint:  04 (contract freeze, lane E); 14 (lane INV14); 23; 24; 25; 27; 28 (a join's Turbo, `turboFor`)
 */
import type { Address, KeyPairSigner } from "@solana/kit";

import { BTC_PRICE, openingLamports } from "./flows";
import { split } from "./opening";
import {
  CREATOR_BPS,
  DAY,
  entriesCloseFor,
  newCampaign,
  sumOf,
  type Join,
  type ModelCampaign,
} from "./invariant-model";
import * as I from "./instructions";
import {
  clock,
  expectFields,
  type Harness,
  type Plan,
  refreshBase,
  refreshSol,
  OPENING_PRICE,
} from "./invariant-harness";
import { turboFor } from "./invariant-turbo";
import type { BrotErrorName } from "./errors";
import { questionOf } from "./invariant-question";
import { usdOf } from "./invariant-seeders";

export type JoinOp = { k: "join"; c: number; baker: number; side: 0 | 1; amount: bigint };
import * as P from "./program";
import { balance } from "./setup";

export const OPEN_USD = 500n;
export const TARGET = (BTC_PRICE * 11n) / 10n;

/** Campaigns counted as open: paid or credit, opened and not yet snapshotted (I7′). */
export const countOpen = (h: Harness) => h.camps.filter((c) => c.counted && !c.snapshot && !c.closed).length;

export const planOpenPaid = (h: Harness, creatorIndex: number, days: number) =>
  planPaid(h, h.creators[creatorIndex], days);

/** A paid opening by `creator`, recorded `Paid` and counted as open (I7′), at the Loaf's price, split and share. */
async function planPaid(h: Harness, creator: KeyPairSigner, days: number): Promise<Plan> {
  const id = h.nextId;
  const t = clock(h);
  const deadline = t + BigInt(days) * DAY;
  const { prize, fee, paid } = split(openingLamports(OPEN_USD, OPENING_PRICE, -8));
  // A creator the random run has drained cannot pay the opening: the operation waits (no transaction), so the
  // run keeps going without a refusal the model does not name.
  const needed = paid + h.rent.campaign + h.rent.vault + 10_000_000n;
  if (balance(h.w, creator.address) < needed) {
    return { ixs: [], deltas: new Map(), label: "openPaid-unfunded", apply: () => undefined };
  }
  refreshBase(h.w);
  refreshSol(h.w);
  const campaign = await P.campaignPda(id);
  const vault = await P.vaultPda(campaign);
  const q = await questionOf(TARGET, deadline);
  const ix = await I.openCampaignIx(creator, {
    id,
    feedId: P.BTC_USD_FEED_ID,
    target: TARGET,
    deadlineAt: deadline,
    tier: P.Tier.Loaf,
    maxLamports: 10n * P.SOL,
  });
  // The program's order: the pause, then the question's marker (section 5.9, after the campaign's creation).
  const error: BrotErrorName | undefined = h.paused
    ? "OpenWhilePaused"
    : h.questions.has(q.key)
      ? "DuplicateQuestion"
      : undefined;
  return {
    ixs: [ix],
    error,
    deltas: new Map<string, bigint>([
      [creator.address, -(paid + h.rent.campaign + h.rent.vault + h.rent.question)],
      [campaign, h.rent.campaign],
      [vault, h.rent.vault + paid],
      [q.marker, h.rent.question],
    ]),
    events: ["CampaignOpened"],
    apply: () => {
      const c = newCampaign({
        label: `c${id}`,
        origin: "Paid",
        shareBps: CREATOR_BPS,
        creator: creator.address,
        prize,
        openingFee: fee,
        deadline,
        opensAt: t,
        entriesCloseAt: entriesCloseFor(t, deadline),
      });
      record(h, c, campaign, vault, q);
    },
  };
}

/** Adds an opened campaign, its marker and its live question to the model; the id moves on. */
export function record(
  h: Harness,
  c: ModelCampaign,
  campaign: Address,
  vault: Address,
  q: { key: string; marker: Address },
) {
  [c.question, c.questionKey] = [q.marker, q.key];
  h.questions.set(q.key, h.camps.length);
  h.camps.push(c);
  h.addrs.push({ campaign, vault });
  h.nextId++;
}

export async function planJoin(h: Harness, op: JoinOp): Promise<Plan> {
  const c = h.camps[op.c];
  const baker = h.bakers[op.baker];
  const { campaign, vault } = h.addrs[op.c];
  const t = clock(h);
  const mine = sumOf(c.joins.filter((j) => j.baker === baker.address));
  const first = !c.joins.some((j) => j.baker === baker.address);
  refreshBase(h.w);
  // The order of the program's refusals (join_campaign.rs): not open, then closed, then the pause.
  const error: BrotErrorName | undefined =
    c.phase !== "Open"
      ? "CampaignNotOpen"
      : t >= c.entriesCloseAt
        ? "EntriesClosed"
        : h.paused
          ? "JoinWhilePaused"
          : undefined;
  // The Join account's index is this baker's joins so far (one account per join, no cap).
  const joinIndex = c.joins.filter((j) => j.baker === baker.address).length;
  // Sprint 28: the Turbo, read from the drawn amount; a bound one lamport short is refused after the pause.
  const { turbo, bound } = turboFor(op.amount);
  const refused = error ?? (bound < turbo ? "TurboAboveMaxLamports" : undefined);
  const ix = await I.joinCampaignIx(baker, campaign, P.BTC_USD_ACCOUNT, {
    side: op.side,
    amount: op.amount,
    expectedEntryTotal: mine,
    joinIndex,
    maxTurboLamports: bound,
  });
  const address = await P.joinPda(campaign, baker.address, joinIndex);
  // Sprint 27: its USD value at the SOL/USD account it reads, the last price when stale (I21).
  const usd = usdOf(h, op.amount, turbo > 0n ? P.JOIN_FLAG.Turbo : 0);
  return {
    ixs: [ix],
    error: refused,
    label: usd.price ? `join-${usd.price}` : turbo > 0n ? "join-turbo" : undefined,
    deltas: new Map<string, bigint>([
      [vault, op.amount + turbo],
      [baker.address, -(op.amount + turbo + (first ? h.rent.entry : 0n) + h.rent.join)],
    ]),
    events: ["EntryAdded"],
    verify: ([added]) => {
      usd.verify(added);
      expectFields(added, { turbo_amount: [turbo, "turboAmount"] });
    },
    apply: () => {
      const join: Join = { baker: baker.address, side: op.side, amount: op.amount, at: t, address, usd: usd.stored };
      if (turbo > 0n) join.turbo = turbo;
      c.joins.push(join);
      c.seq += 1n;
    },
  };
}

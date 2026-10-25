/**
 * Purpose: the randomized test's opening and joining operations: a paid opening (the 10% fee and the prize), a
 *          team opening (free, or paid by the last team key with no share), a join on either side, the pause, each
 *          with its expected refusal and changes.
 * Version: 0.1.1 (Sprint 23's scaffold review: a team key's paid opening; 0.1.0, Sprint 14: each join keeps its
 *          Join account; the events each emits, for X0.4)
 * Sprint:  04 (contract freeze, lane E); 14 (lane INV14); 23
 */
import type { Address, KeyPairSigner } from "@solana/kit";

import { BTC_PRICE, openingLamports } from "./flows";
import { FREE, split } from "./opening";
import { DAY, entriesCloseFor, newCampaign, sumOf, type Join, type ModelCampaign } from "./invariant-model";
import * as I from "./instructions";
import { clock, type Harness, type Plan, refreshBase, refreshSol, OPENING_PRICE } from "./invariant-harness";
import type { BrotErrorName } from "./errors";

export type JoinOp = { k: "join"; c: number; baker: number; side: 0 | 1; amount: bigint };
import * as P from "./program";
import { balance } from "./setup";

export const OPEN_USD = 500n;
export const TARGET = (BTC_PRICE * 11n) / 10n;

/** Campaigns the valve counts: paid, opened and not yet snapshotted (I7). */
export const countOpen = (h: Harness) => h.camps.filter((c) => c.counted && !c.snapshot && !c.closed).length;

export const planOpenPaid = (h: Harness, creatorIndex: number, days: number) =>
  planPaid(h, h.creators[creatorIndex], days, false);

/**
 * A paid opening by `creator`, recorded `Paid` and counted by the valve (I7′), at one price and split: a creator's,
 * with its share, or since Sprint 23's scaffold review a team key's (`team`), with none (spec 1.0 §3.3, §5.1).
 */
async function planPaid(h: Harness, creator: KeyPairSigner, days: number, team: boolean): Promise<Plan> {
  const id = h.nextId;
  const t = clock(h);
  const deadline = t + BigInt(days) * DAY;
  const { prize, fee, paid } = split(openingLamports(OPEN_USD, OPENING_PRICE, -8));
  // A creator the random run has drained cannot pay the opening: the operation waits (no transaction), so the
  // run keeps going without a refusal the model does not name.
  const needed = paid + h.rent.campaign + h.rent.vault + 10_000_000n;
  if (balance(h.w, creator.address) < needed) {
    const label = `${team ? "openTeamPaid" : "openPaid"}-unfunded`;
    return { ixs: [], deltas: new Map(), label, apply: () => undefined };
  }
  refreshBase(h.w);
  refreshSol(h.w);
  const campaign = await P.campaignPda(id);
  const vault = await P.vaultPda(campaign);
  const ix = await I.openCampaignIx(creator, {
    id,
    feedId: P.BTC_USD_FEED_ID,
    target: TARGET,
    deadlineAt: deadline,
    openingUsd: OPEN_USD,
    maxLamports: 10n * P.SOL,
  });
  const error: BrotErrorName | undefined = h.paused
    ? "OpenWhilePaused"
    : countOpen(h) >= h.max
      ? "TooManyOpenCampaigns"
      : undefined;
  return {
    ixs: [ix],
    error,
    deltas: new Map<string, bigint>([
      [creator.address, -(paid + h.rent.campaign + h.rent.vault)],
      [campaign, h.rent.campaign],
      [vault, h.rent.vault + paid],
    ]),
    events: ["CampaignOpened"],
    label: team ? "openTeamPaid" : undefined,
    apply: () => {
      const c = newCampaign({
        label: `${team ? "tp" : "c"}${id}`,
        team,
        counted: true,
        creator: creator.address,
        prize,
        openingFee: fee,
        deadline,
        opensAt: t,
        entriesCloseAt: entriesCloseFor(t, deadline),
      });
      record(h, c, campaign, vault);
    },
  };
}

/**
 * Team openings (TP section 3.4.10): free and outside the valve (`House`); since Sprint 23's scaffold review the
 * last team key pays on every third campaign id, a paid opening without a share, so the fixed seed takes both kinds
 * to a snapshot and still reaches every case `MUST_REACH` names.
 */
export async function planOpenTeam(h: Harness, memberIndex: number): Promise<Plan> {
  const member = h.team[memberIndex];
  if (h.team.length > 1 && memberIndex === h.team.length - 1 && h.nextId % 3n === 1n)
    return planPaid(h, member, 7, true);
  const id = h.nextId;
  const t = clock(h);
  const deadline = t + 7n * DAY;
  refreshBase(h.w);
  const campaign = await P.campaignPda(id);
  const vault = await P.vaultPda(campaign);
  const ix = await I.openCampaignIx(member, {
    id,
    feedId: P.BTC_USD_FEED_ID,
    target: TARGET,
    deadlineAt: deadline,
    ...FREE,
  });
  return {
    ixs: [ix],
    error: h.paused ? "OpenWhilePaused" : undefined,
    deltas: new Map<string, bigint>([
      [member.address, -(h.rent.campaign + h.rent.vault)],
      [campaign, h.rent.campaign],
      [vault, h.rent.vault],
    ]),
    events: ["CampaignOpened"],
    apply: () => {
      const c = newCampaign({
        label: `t${id}`,
        team: true,
        creator: member.address,
        prize: 0n,
        openingFee: 0n,
        deadline,
        opensAt: t,
        entriesCloseAt: entriesCloseFor(t, deadline),
      });
      record(h, c, campaign, vault);
    },
  };
}

/** Adds an opened campaign to the model and its addresses to the harness; the id moves on. */
function record(h: Harness, c: ModelCampaign, campaign: Address, vault: Address) {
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
  const ix = await I.joinCampaignIx(baker, campaign, P.BTC_USD_ACCOUNT, {
    side: op.side,
    amount: op.amount,
    expectedEntryTotal: mine,
    joinIndex,
  });
  const address = await P.joinPda(campaign, baker.address, joinIndex);
  return {
    ixs: [ix],
    error,
    deltas: new Map<string, bigint>([
      [vault, op.amount],
      [baker.address, -(op.amount + (first ? h.rent.entry : 0n) + h.rent.join)],
    ]),
    events: ["EntryAdded"],
    apply: () => {
      const join: Join = { baker: baker.address, side: op.side, amount: op.amount, at: t, address };
      c.joins.push(join);
      c.seq += 1n;
    },
  };
}

export async function planPause(h: Harness, pause: boolean): Promise<Plan> {
  const ix = pause ? await I.pauseEntriesIx(h.team[0]) : await I.resumeEntriesIx(h.admin);
  const error = pause ? (h.paused ? "AlreadyPaused" : undefined) : h.paused ? undefined : "NotPaused";
  return {
    ixs: [ix],
    error,
    deltas: new Map(),
    events: [pause ? "EntriesPaused" : "EntriesResumed"],
    apply: () => {
      h.paused = pause;
    },
  };
}

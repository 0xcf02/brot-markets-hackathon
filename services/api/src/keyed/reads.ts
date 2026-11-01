/**
 * Purpose: the keyed API's reads (Sprint 38), from the same chain snapshot as the public routes and the same DTO
 *          (dto.ts, dto-v5.ts), so a field means the same thing in both and changes only by being added (TP §6):
 *          `campaigns` (the list and one campaign, exactly the public shapes); `pools`, each campaign's money: its YES
 *          and NO pools, prize, minimum entry, entries, seeders, Turbo pool, vouchers and added-prize totals (the
 *          campaign's `PrizeSponsor` items left out: the campaign route has them); `schedules`, each campaign's times
 *          (its `schedule`, review end and resolution); and `results`, the resolved campaigns (in review, paid or void)
 *          with their outcome and final pools. Each list takes `state`, `limit` and `offset` as the public list does,
 *          an unknown parameter a 400; `results` takes only the resolved states. Every list carries `as_of_slot` and
 *          `chain_time`. Nothing here reads a wallet, a Crumbs balance or any private field: there is none in the
 *          snapshot.
 * Version: 0.1.0
 * Sprint:  38 (the open API with keys, built switched off)
 */
import { toCampaign, type PublicCampaign } from "../dto";
import { BadQuery, parseListQuery } from "../query";
import type { Row, Snapshot } from "../snapshot";
import type { TeamLabels } from "../team-labels";
import { keyedFail, keyedJson } from "./http";

const ADDRESS = "[1-9A-HJ-NP-Za-km-z]{32,44}";
const DETAIL = new RegExp(`^/campaigns/(${ADDRESS})$`);
const RESOLVED = new Set(["in_review", "paid", "void"]);

const pools = (c: PublicCampaign) => {
  const { items: _items, ...sponsors } = c.sponsors;
  return {
    ...{ address: c.address, id: c.id, state: c.state, currency: c.currency },
    ...{ pool_yes: c.pool_yes, pool_no: c.pool_no, prize_lamports: c.prize_lamports },
    ...{ min_entry_lamports: c.min_entry_lamports, entries_count: c.entries_count },
    ...{ seeders: c.seeders, turbo: c.turbo, vouchers: c.vouchers, sponsors },
  };
};
const schedules = (c: PublicCampaign) => ({
  ...{ address: c.address, id: c.id, state: c.state, schedule: c.schedule },
  ...{ review_ends_at: c.review_ends_at, resolved_at: c.resolved_at },
});
const results = (c: PublicCampaign) => ({
  ...{ address: c.address, id: c.id, state: c.state, kind: c.kind, status: c.status, outcome: c.outcome },
  ...{ resolved_at: c.resolved_at, review_ends_at: c.review_ends_at, currency: c.currency },
  ...{ pool_yes: c.pool_yes, pool_no: c.pool_no, prize_lamports: c.prize_lamports },
});
const VIEWS = { campaigns: (c: PublicCampaign) => c, pools, schedules, results } as const;
export type KeyedView = keyof typeof VIEWS;

/** The keyed read a path (after the prefix) names, or null when it names none. */
export function keyedReadOf(path: string): { view: KeyedView; address: string | null } | null {
  const detail = DETAIL.exec(path);
  if (detail) return { view: "campaigns", address: detail[1]! };
  const view = path.slice(1);
  return Object.hasOwn(VIEWS, view) ? { view: view as KeyedView, address: null } : null;
}

const campaignOf = (snap: Snapshot, row: Row, labels: TeamLabels | undefined) =>
  toCampaign(row, {
    teamLabel: labels?.labelOf(row.address.toString(), row.campaign.id, row.campaign.opensAt) ?? null,
    sponsors: snap.sponsors?.get(row.address.toString()) ?? [],
    team: snap.team?.map(String) ?? null,
  });

/**
 * The fix round: a read checked before the ledger counts it (no snapshot, a parameter where none is taken, no such
 * campaign, a bad query): the refusal, or null when the read can be answered. A refused read spends no quota.
 */
export function checkRead(read: { view: KeyedView; address: string | null }, url: URL, snap: Snapshot | null) {
  if (!snap) return keyedFail(503, "starting", "the first chain read has not finished");
  if (read.address !== null) {
    if (url.search) return keyedFail(400, "bad_query", "this route takes no parameters");
    if (!snap.rows.some((r) => r.address.toString() === read.address))
      return keyedFail(404, "not_found", "no campaign at that address");
    return null;
  }
  try {
    const states = parseListQuery(url).states;
    if (read.view === "results" && states !== null && ![...states].every((s) => RESOLVED.has(s)))
      return keyedFail(400, "bad_query", "results take state in_review, paid, void or resolved");
  } catch (error) {
    if (error instanceof BadQuery) return keyedFail(400, "bad_query", error.message);
    throw error;
  }
  return null;
}

/** Answers one keyed read from the snapshot; `headers` (the key's quota) go on every answer. */
export function keyedRead(
  read: { view: KeyedView; address: string | null },
  url: URL,
  snap: Snapshot | null,
  labels: TeamLabels | undefined,
  headers: Record<string, string>,
): Response {
  if (!snap) return keyedFail(503, "starting", "the first chain read has not finished", headers);
  const fresh = { as_of_slot: snap.asOfSlot, chain_time: snap.chain.unixTimestamp };
  if (read.address !== null) {
    if (url.search) return keyedFail(400, "bad_query", "this route takes no parameters", headers);
    const row = snap.rows.find((r) => r.address.toString() === read.address);
    if (!row) return keyedFail(404, "not_found", "no campaign at that address", headers);
    return keyedJson({ ...fresh, campaign: campaignOf(snap, row, labels) }, 200, headers);
  }
  let query;
  try {
    query = parseListQuery(url);
  } catch (error) {
    if (error instanceof BadQuery) return keyedFail(400, "bad_query", error.message, headers);
    throw error;
  }
  let states = query.states;
  if (read.view === "results") {
    if (states !== null && ![...states].every((s) => RESOLVED.has(s)))
      return keyedFail(400, "bad_query", "results take state in_review, paid, void or resolved", headers);
    states ??= RESOLVED;
  }
  const matching = snap.rows.filter((row) => !states || states.has(toCampaign(row).state));
  const page = matching
    .slice(query.offset, query.offset + query.limit)
    .map((row) => VIEWS[read.view](campaignOf(snap, row, labels)));
  const body = { ...fresh, total: matching.length, offset: query.offset, limit: query.limit, [read.view]: page };
  return keyedJson(body, 200, headers);
}

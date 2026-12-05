/**
 * Purpose: one run's price records across every open kind 19 Cake (QUESTION-FORMATS-SPEC 1.0.3 section 3.4; the fix
 *          round, red team M3 and coordinator M3) [ORCH 2026-11-24]: the due records grouped by moment, each moment's
 *          missing proofs posted once (cake-price.ts) and shared, then each record landed alone. Every record is a task
 *          with its own back-off (cake-memory.ts), so the tries span the 24-hour grace on the kept update. A refusal
 *          other than `RecordAlreadyMade` (someone else recorded it) backs off; a dry run counts as a try. Alerts, once
 *          each: `cake_grace_ending` after the third failed try (`early`), in the last eighth of the grace (`ending`)
 *          and when the budget is spent (`spent`); `cake_feed_unfetchable` per Cake and moment, at once on a 403, on a
 *          404 only once the moment is ten minutes old, and for a feed the devnet build does not record. Since Sprint
 *          48's fix round a record whose build throws (the SDK refuses a Cake not at `["cake", owner]`) is that
 *          record's failed try: it never ends the run nor skips its other records and the scan after it.
 * Version: 0.1.1 (Sprint 48's fix round: a build error is one record's; 0.1.0)
 * Sprint:  47 (lane qs: the fix round); 48
 */
import type { CakeTask } from "./cake-duty";
import { postProofs, proofKey, recordItem, type MomentItem } from "./cake-price";
import { feedHex, type Missing } from "./cake-rules";
import { HermesRefused } from "./pyth-hermes";

/** A 404 for a moment younger than this is "not yet", never unfetchable [PROP]. */
export const NOT_YET_SECS = 600n;
/** The early alert after this many failed tries [PROP: about 7 minutes in]. */
export const EARLY_AFTER_TRIES = 3;

export type Moment = { at: bigint; lastAt: bigint; grace: bigint; items: MomentItem[] };

/** Adds the price records of `task` due now (at least `settle` seconds after their moment) to `moments`. */
export function gather(
  moments: Map<bigint, Moment>,
  t: CakeTask,
  due: readonly Missing[],
  recordable: ReadonlySet<string> | null,
) {
  for (const m of due) {
    const feed = feedHex(m.feedId!);
    if (recordable && !recordable.has(feed)) {
      t.alert("cake_feed_unfetchable", `${t.cakeAt}:${m.at}`, {
        campaign: t.campaign,
        why: "not a recordable devnet feed",
      });
      continue;
    }
    const moment = moments.get(m.at!) ?? { at: m.at!, lastAt: m.lastAt!, grace: m.lastAt! - m.at!, items: [] };
    moment.items.push({ cake: t.cakeAt, owner: t.campaign, subject: m.subject, what: m.what, feed });
    moments.set(m.at!, moment);
  }
}

type Run = Pick<CakeTask, "deps" | "landing" | "nowMs" | "report" | "alert"> & { now: bigint; inBudget: () => boolean };

const itemKey = (i: MomentItem) => `price:${i.cake}:${i.subject}:${i.what}`;

/** One failed or simulated try of `item`, with its alerts. */
function failedTry(r: Run, item: MomentItem, moment: Moment, why: string) {
  const key = itemKey(item);
  r.report.failed++;
  const spent = r.deps.memory.failed(key, r.nowMs);
  const tries = r.deps.memory.tries(key);
  const detail = { campaign: item.owner, subject: item.subject, what: item.what, tries, lastAt: Number(moment.lastAt) };
  const base = `${item.cake}:${item.subject}:${item.what}`;
  if (tries >= EARLY_AFTER_TRIES) r.alert("cake_grace_ending", `${base}:early`, { ...detail, stage: "early" });
  if (spent) r.alert("cake_grace_ending", `${base}:spent`, { ...detail, stage: "spent" });
  r.deps.log("cake-price", { campaign: item.owner, subject: item.subject, tries, detail: why });
}

export async function recordMoments(r: Run, moments: Map<bigint, Moment>): Promise<number> {
  let recorded = 0;
  for (const moment of [...moments.values()].sort((a, b) => (a.at < b.at ? -1 : 1))) {
    for (const item of moment.items)
      if (moment.lastAt - r.now < moment.grace / 8n)
        r.alert("cake_grace_ending", `${item.cake}:${item.subject}:${item.what}:ending`, {
          campaign: item.owner,
          stage: "ending",
          lastAt: Number(moment.lastAt),
        });
    const ready = moment.items.filter((i) => r.deps.memory.mayTry(itemKey(i), r.nowMs));
    if (ready.length === 0 || !r.inBudget()) continue;
    const post = r.deps.postProofs ?? postProofs;
    const store = r.deps.memory;
    try {
      const posted = await post({ ...r.deps.price!, landing: r.landing }, store, moment.at, [
        ...new Set(ready.map((i) => i.feed)),
      ]);
      if (posted.failed || posted.wouldSend)
        for (const i of ready) failedTry(r, i, moment, posted.failed ?? "a dry run");
      if (posted.failed || posted.wouldSend) continue;
    } catch (error) {
      unfetchable(r, moment, ready, error);
      for (const i of ready) failedTry(r, i, moment, error instanceof Error ? error.message : String(error));
      continue;
    }
    for (const item of ready) {
      const proof = store.proofs.get(proofKey(item.feed, moment.at));
      if (!proof) {
        failedTry(r, item, moment, "Pyth's answer did not prove its feed at the moment");
        continue;
      }
      const landed = await recordItem(r.landing, item, proof).catch((e: Error) => e);
      if (landed instanceof Error) {
        failedTry(r, item, moment, landed.message);
        continue;
      }
      if (landed.ok === true || (landed.ok === false && landed.refusal === "RecordAlreadyMade")) {
        recorded += landed.ok === true ? 1 : 0;
        r.deps.memory.done(itemKey(item));
      } else {
        // A record the program refused or the cluster dropped is retried with a fresh proof: the posted account may be
        // reclaimed by the hourly scan before the retry, and a closed account is refused for good (red team RT-7).
        if (landed.ok === false) store.proofs.delete(proofKey(item.feed, moment.at));
        failedTry(r, item, moment, landed.ok === "wouldSend" ? "a dry run" : landed.detail);
      }
    }
  }
  return recorded;
}

/** A 403 at once; a 404 once the moment is old enough not to be "not yet". */
function unfetchable(r: Run, moment: Moment, items: readonly MomentItem[], error: unknown) {
  if (!(error instanceof HermesRefused)) return;
  if (!error.unfetchable && !(error.status === 404 && r.now - moment.at >= NOT_YET_SECS)) return;
  for (const i of items)
    r.alert("cake_feed_unfetchable", `${i.cake}:${moment.at}`, {
      campaign: i.owner,
      status: error.status,
      feed: i.feed,
    });
}

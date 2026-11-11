/**
 * Purpose: one read of everything the Vitrine tab shows about one campaign, in parallel on Bun's own Postgres client
 *          (no dependency): first which campaign (campaigns.ts: the one asked for, else the newest not stopped; an
 *          unknown one is a 404), then, each with the campaign as `$1`, the conveyor, the oven and its queue, the days,
 *          the stages per touch, the rates, the time to hot, the investor deck, the profiles, the counter, the feed,
 *          the machine and, when configured, Umami within the campaign's dates. A probe asks first whether the role may
 *          read call_requests and brot_due; what it may not read, or a guarded read that fails, comes back as null
 *          (the queue) or as no open call (the counter), never as a failed page. So does a failed Umami read.
 * Version: 0.3.0 (2026-11-07: by campaign, and the stages; 0.2.0, 2026-11-03: the probe, the queue, the open call
 *          requests, the replies and the mailbox)
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02); Vitrine by campaign (2026-11-07)
 */
import { SQL } from "bun";

import { type Campaign, pickCampaign, STAGES, stagesOf } from "./campaigns";
import { counterOf, feedOf } from "./leads";
import * as Q from "./queries";
import * as G from "./queries-guarded";
import { conveyorOf, deckOf, leakiest, median, ovenOf, queueOf, ratesOf } from "./shape";

export type Db = InstanceType<typeof SQL>;
export type Sources = { db: Db; umami: { db: Db; website: string } | null };

export const connect = (url: string): Db => new SQL({ url, max: 4, idleTimeout: 60 });

type Row = Record<string, unknown>;
export const rows = (db: Db, text: string, params: unknown[] = []): Promise<Row[]> =>
  db.unsafe(text, params) as Promise<Row[]>;
const one = async (db: Db, text: string, params: unknown[] = []): Promise<Row> =>
  (await rows(db, text, params))[0] ?? {};

/** How many days of sends the chart shows, how many leads the counter and lines the feed. */
export const LIMITS = { days: 14, counter: 20, feed: 12 } as const;

/** A read that may fail (a grant not given yet, a view changed): null, and one line in the log naming it. */
async function guarded<T>(name: string, read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch (error) {
    console.warn(`vitrine: ${name} read failed (${error instanceof Error ? error.name : "Error"})`);
    return null;
  }
}

/** Umami knows no campaign: its numbers within the campaign's dates, and zero for one that never started. */
async function umamiOf(src: Sources["umami"], c: Campaign) {
  if (!src) return null;
  if (!c.startedAt) return { pageviews: 0, visits: 0, known: 0 };
  const r = await guarded("umami", () => one(src.db, Q.UMAMI, [src.website, c.startedAt, c.stoppedAt]));
  return r ? { pageviews: Number(r.pageviews ?? 0), visits: Number(r.visits ?? 0), known: Number(r.known ?? 0) } : null;
}

/** The counter with the open call requests when the role can read them, else without; a failed read with the
 *  table falls back to the read without it, so the counter never disappears for a call. */
async function counterRows(db: Db, id: number, calls: boolean): Promise<Row[]> {
  if (calls) {
    const r = await guarded("counter with calls", () => rows(db, G.counterSql(true), [id, LIMITS.counter]));
    if (r) return r;
  }
  return rows(db, G.counterSql(false), [id, LIMITS.counter]);
}

export async function overview(src: Sources, asked: number | null = null, now = new Date()) {
  const { db } = src;
  const [campaign, probe] = await Promise.all([
    pickCampaign((text, params) => rows(db, text, params), asked),
    guarded("probe", () => one(db, G.PROBE)).then((p) => p ?? {}),
  ]);
  const id = campaign.id;
  const [can, due] = [probe.calls === true, probe.due === true];
  const [conveyor, oven, days, stages, rates, toHot, deck, profiles, counter, feed, machine, umami, dueNow, blocked] =
    await Promise.all([
      one(db, Q.CONVEYOR, [id]),
      one(db, Q.OVEN, [id]),
      rows(db, Q.DAYS, [id, LIMITS.days]),
      rows(db, STAGES, [id]),
      rows(db, Q.RATES, [id]),
      rows(db, Q.TO_HOT, [id]),
      rows(db, Q.DECK, [id, "investor"]),
      rows(db, Q.PROFILES, [id]),
      counterRows(db, id, can),
      rows(db, Q.FEED, [id, LIMITS.feed]),
      one(db, Q.MACHINE, [id]),
      umamiOf(src.umami, campaign),
      due ? guarded("due", () => one(db, G.DUE, [id])) : null,
      due ? guarded("blocked", () => rows(db, G.BLOCKED, [id])) : null,
    ]);
  const journey = conveyorOf(conveyor);
  const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
  return {
    asOf: now.toISOString(),
    campaign,
    conveyor: { ...journey, leakiest: leakiest(journey.steps) },
    oven: { ...ovenOf(oven, now, campaign.status === "running"), ...queueOf(dueNow, blocked) },
    days: days.map((d) => ({ day: String(d.day), sent: Number(d.sent) })),
    stages: stagesOf(stages),
    rates: ratesOf(rates),
    hoursToHot: median(toHot.map((r) => Number(r.hours))),
    hotMeasured: toHot.length,
    deck: deckOf(deck),
    profiles: profiles.map((p) => ({ profile: String(p.profile), people: Number(p.people) })),
    counter: counterOf(counter),
    feed: feedOf(feed),
    machine: {
      collectorSince: iso(machine.collector_since),
      lastListmonk: iso(machine.last_listmonk),
      lastWelcome: iso(machine.last_welcome),
      lastMailbox: iso(machine.last_mailbox),
      replies: { people: Number(machine.replies_person ?? 0), auto: Number(machine.replies_auto ?? 0) },
      suppressed: Number(machine.suppressed ?? 0),
    },
    umami,
  };
}

export type Overview = Awaited<ReturnType<typeof overview>>;

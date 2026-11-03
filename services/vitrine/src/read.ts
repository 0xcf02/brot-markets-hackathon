/**
 * Purpose: one read of everything the Vitrine tab shows, in parallel on Bun's own Postgres client (no dependency):
 *          the conveyor, the oven and its queue, the days, the rates, the time to hot, the investor deck, the
 *          profiles, the counter, the feed, the machine and, when configured, Umami. A probe asks first whether the
 *          role may read call_requests and brot_due; what it may not read, or a guarded read that fails, comes back
 *          as null (the queue) or as no open call (the counter), never as a failed page. So does a failed Umami read.
 * Version: 0.2.0 (2026-11-03: the probe, the queue, the open call requests, the replies and the mailbox)
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02)
 */
import { SQL } from "bun";

import { counterOf, feedOf } from "./leads";
import * as Q from "./queries";
import * as G from "./queries-guarded";
import { conveyorOf, deckOf, leakiest, median, ovenOf, queueOf, ratesOf } from "./shape";

export type Db = InstanceType<typeof SQL>;
export type Sources = { db: Db; umami: { db: Db; website: string } | null };

export const connect = (url: string): Db => new SQL({ url, max: 4, idleTimeout: 60 });

type Row = Record<string, unknown>;
const rows = (db: Db, text: string, params: unknown[] = []): Promise<Row[]> =>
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

async function umamiOf(src: Sources["umami"]) {
  if (!src) return null;
  const r = await guarded("umami", () => one(src.db, Q.UMAMI, [src.website]));
  return r ? { pageviews: Number(r.pageviews ?? 0), visits: Number(r.visits ?? 0), known: Number(r.known ?? 0) } : null;
}

/** The counter with the open call requests when the role can read them, else without; a failed read with the
 *  table falls back to the read without it, so the counter never disappears for a call. */
async function counterRows(db: Db, calls: boolean): Promise<Row[]> {
  if (calls) {
    const r = await guarded("counter with calls", () => rows(db, G.counterSql(true), [LIMITS.counter]));
    if (r) return r;
  }
  return rows(db, G.counterSql(false), [LIMITS.counter]);
}

export async function overview(src: Sources, now = new Date()) {
  const { db } = src;
  const probe = (await guarded("probe", () => one(db, G.PROBE))) ?? {};
  const [can, due] = [probe.calls === true, probe.due === true];
  const [conveyor, oven, days, rates, toHot, deck, profiles, counter, feed, machine, umami, dueNow, blocked] =
    await Promise.all([
      one(db, Q.CONVEYOR),
      one(db, Q.OVEN),
      rows(db, Q.DAYS, [LIMITS.days]),
      rows(db, Q.RATES),
      rows(db, Q.TO_HOT),
      rows(db, Q.DECK, ["investor"]),
      rows(db, Q.PROFILES),
      counterRows(db, can),
      rows(db, Q.FEED, [LIMITS.feed]),
      one(db, Q.MACHINE),
      umamiOf(src.umami),
      due ? guarded("due", () => one(db, G.DUE)) : null,
      due ? guarded("blocked", () => rows(db, G.BLOCKED)) : null,
    ]);
  const journey = conveyorOf(conveyor);
  const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
  return {
    asOf: now.toISOString(),
    conveyor: { ...journey, leakiest: leakiest(journey.steps) },
    oven: { ...ovenOf(oven, now), ...queueOf(dueNow, blocked) },
    days: days.map((d) => ({ day: String(d.day), sent: Number(d.sent) })),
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

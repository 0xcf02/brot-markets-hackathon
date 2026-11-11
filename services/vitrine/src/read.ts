/**
 * Purpose: one read of everything the Vitrine tab shows, in parallel on Bun's own Postgres client (no dependency):
 *          the conveyor, the oven, the days, the rates, the time to hot, the investor deck, the profiles, the counter,
 *          the feed, the machine and, when configured, Umami. A failed Umami read does not fail the page: it comes
 *          back as null and the page says so.
 * Version: 0.1.0
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02)
 */
import { SQL } from "bun";

import * as Q from "./queries";
import { conveyorOf, counterOf, deckOf, feedOf, leakiest, median, ovenOf, ratesOf } from "./shape";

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

async function umamiOf(src: Sources["umami"]) {
  if (!src) return null;
  try {
    const r = await one(src.db, Q.UMAMI, [src.website]);
    return { pageviews: Number(r.pageviews ?? 0), visits: Number(r.visits ?? 0), known: Number(r.known ?? 0) };
  } catch (error) {
    console.warn(`vitrine: umami read failed (${error instanceof Error ? error.name : "Error"})`);
    return null;
  }
}

export async function overview(src: Sources, now = new Date()) {
  const { db } = src;
  const [conveyor, oven, days, rates, toHot, deck, profiles, counter, feed, machine, umami] = await Promise.all([
    one(db, Q.CONVEYOR),
    one(db, Q.OVEN),
    rows(db, Q.DAYS, [LIMITS.days]),
    rows(db, Q.RATES),
    rows(db, Q.TO_HOT),
    rows(db, Q.DECK, ["investor"]),
    rows(db, Q.PROFILES),
    rows(db, Q.COUNTER, [LIMITS.counter]),
    rows(db, Q.FEED, [LIMITS.feed]),
    one(db, Q.MACHINE),
    umamiOf(src.umami),
  ]);
  const journey = conveyorOf(conveyor);
  const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
  return {
    asOf: now.toISOString(),
    conveyor: { ...journey, leakiest: leakiest(journey.steps) },
    oven: ovenOf(oven, now),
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
      suppressed: Number(machine.suppressed ?? 0),
    },
    umami,
  };
}

export type Overview = Awaited<ReturnType<typeof overview>>;

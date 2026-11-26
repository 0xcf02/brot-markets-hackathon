/**
 * Purpose: one whole minute of a race read from Pyth's service (Sprint 51 fix round, lane qs; red team H1): the first update at
 *          or after the minute for each feed a subject still wants, from EVERY blob of the answer (feeds in different Pythnet
 *          slots come back as separate blobs), a feed the joint answer lacks asked for alone, and the verdict per feed: it
 *          reaches its target (a hit), it does not (no touch this minute), or it was NOT READ (absent after the retry, or an
 *          update that is not the first at or after the minute). The scan never passes a minute with a feed not read. Pure
 *          but for the service call; the program's rules (`firstAt`, 60 s of freshness, the exponent, `reached`) are held to
 *          `record_touch.rs` by race-rules.ts.
 * Version: 0.2.0 (the delta round: a 404 is a verdict per feed; 0.1.0)
 * Sprint:  51 (lane qs: the delta round)
 */
import type { Cake } from "@brot/sdk/read";

import { feedHex } from "./cake-rules";
import { firstAt, HermesRefused, type AccumulatorUpdate, type HermesClient } from "./pyth-hermes";
import { reached, TOUCH_FRESH_SECS, wantsMinute } from "./race-rules";

export type Hit = { subject: number; feed: string };

export type MinuteRead = {
  hits: Hit[];
  /** The blob that holds each feed's update (its VAA is the one its proof needs). */
  byFeed: Map<string, AccumulatorUpdate>;
  /** Feeds a wanted subject needs that were not read this minute: the minute is not scanned. */
  unread: string[];
  /** Feeds whose own request the service answered 404 (it holds no update for them): a hole when the minute is old. */
  refused: string[];
};

/** At most this many feeds of one minute are asked for again alone. */
const ALONE_MAX = 3;

const blobsOf = async (hermes: HermesClient, feeds: readonly string[], m: bigint) =>
  hermes.updatesAt ? hermes.updatesAt(feeds, m) : [await hermes.updateAt(feeds, m)];

export async function readMinute(
  cake: Cake,
  subjects: readonly number[],
  hermes: HermesClient,
  m: bigint,
): Promise<MinuteRead> {
  const wanted = subjects.filter((i) => wantsMinute(cake, i, m));
  const feeds = [...new Set(wanted.map((i) => feedHex(cake.subjects[i]!.feedId)))];
  const byFeed = new Map<string, AccumulatorUpdate>();
  const take = (blobs: AccumulatorUpdate[]) => {
    for (const b of blobs)
      for (const u of b.updates) {
        const f = feedHex(u.parsed.feedId);
        if (feeds.includes(f) && !byFeed.has(f)) byFeed.set(f, b);
      }
  };
  if (feeds.length === 0) return { hits: [], byFeed, unread: [], refused: [] };
  // A 404 is the service saying it holds no update for THAT request: a verdict per feed, never the whole minute's (red team D4).
  const refused = new Set<string>();
  const ask = async (fs: string[]) => {
    try {
      take(await blobsOf(hermes, fs, m));
    } catch (error) {
      if (!(error instanceof HermesRefused && error.status === 404)) throw error;
      for (const f of fs) refused.add(f);
      return false;
    }
    return true;
  };
  // A joint 404 asks every feed alone (the joint answer holds nothing); an answer that lacks a feed asks a few of them again.
  const joint = await ask(feeds);
  if (!joint && feeds.length > 1) {
    refused.clear();
    for (const f of feeds) await ask([f]);
  } else if (joint) for (const f of feeds.filter((x) => !byFeed.has(x)).slice(0, ALONE_MAX)) await ask([f]);
  const unread: string[] = [];
  const hits: Hit[] = [];
  for (const feed of feeds) {
    const u = byFeed.get(feed)?.updates.find((x) => feedHex(x.parsed.feedId) === feed);
    if (!u || !firstAt(u.parsed, m)) {
      unread.push(feed);
      continue;
    }
    if (u.parsed.publishTime - m > TOUCH_FRESH_SECS) continue; // the service's first update is too late to prove the minute
    for (const i of wanted)
      if (feedHex(cake.subjects[i]!.feedId) === feed && u.parsed.exponent === cake.records[i]!.exponent)
        if (reached(cake, i, u.parsed.price)) hits.push({ subject: i, feed });
  }
  return { hits, byFeed, unread, refused: [...refused] };
}

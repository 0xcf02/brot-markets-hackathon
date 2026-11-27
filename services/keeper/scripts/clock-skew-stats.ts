/**
 * Purpose: the figures of the clock skew sampler (clock-skew-sampler.ts; Sprint 51, lane qs; QUESTION-FORMATS-SPEC section 19):
 *          for each DISTINCT update of a sponsored price account (its feed and `publish_time`), the lag `block time of the slot
 *          that posted it - publish_time` (the cluster's clock against Pyth's publish time: its sign and size), and, per
 *          sample, the cluster's Clock against its own block time (`Clock.unix_timestamp - getBlockTime(slot)`, which should be
 *          zero) and against the sampler's own wall clock. Prints the least, the median, the 99th percentile and the largest
 *          absolute value of each, the sign, the counts and the UTC hours the samples cover, and whether the largest absolute lag
 *          is under `CLOCK_MARGIN` (60 s).
 * Usage:   bun services/keeper/scripts/clock-skew-stats.ts <samples.jsonl>
 * Version: 0.2.0 (Sprint 52: the distinct UTC days and whether three days with 12 hours each are complete)
 * Sprint:  51 (lane qs), 52
 */
import { readFileSync } from "node:fs";

type Fed = { publishTime?: number; postedSlot?: number; postedBlockTime?: number | null };
type Line = { wallMs: number; clockTs?: number; clockBt?: number | null; feeds?: Record<string, Fed>; error?: string };

const lines = readFileSync(process.argv[2] ?? "", "utf8")
  .split("\n")
  .filter(Boolean)
  .map((l) => JSON.parse(l) as Line);
const ok = lines.filter((l) => l.feeds !== undefined && l.clockTs !== undefined);

const stats = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const q = (p: number) => s[Math.min(s.length - 1, Math.floor(p * s.length))] ?? null;
  const abs = s.map(Math.abs);
  return {
    n: s.length,
    min: s[0] ?? null,
    median: q(0.5),
    p99: q(0.99),
    max: s[s.length - 1] ?? null,
    maxAbs: abs.length ? Math.max(...abs) : null,
    negative: s.filter((x) => x < 0).length,
    zero: s.filter((x) => x === 0).length,
    positive: s.filter((x) => x > 0).length,
  };
};

const updates = new Map<string, number>(); // feed:publishTime -> lag
for (const l of ok)
  for (const [feed, f] of Object.entries(l.feeds!))
    if (f.publishTime && typeof f.postedBlockTime === "number") updates.set(`${feed}:${f.publishTime}`, f.postedBlockTime - f.publishTime);
const hours = new Set(ok.map((l) => new Date(l.wallMs).toISOString().slice(0, 13)));
const days = new Set([...hours].map((h) => h.slice(0, 10)));
const lag = stats([...updates.values()]);
const out = {
  samples: { cycles: ok.length, accountReads: ok.reduce((n, l) => n + Object.keys(l.feeds!).length, 0), failedCycles: lines.length - ok.length },
  hours: { count: hours.size, list: [...hours].sort() },
  // Sprint 52: the race's bit needs at least three separate UTC days of samples, each with 12 or more distinct hours
  days: { count: days.size, list: [...days].sort(), hoursPerDay: Object.fromEntries([...days].sort().map((d) => [d, [...hours].filter((h) => h.startsWith(d)).length])) },
  threeDaysComplete: [...days].filter((d) => [...hours].filter((h) => h.startsWith(d)).length >= 12).length >= 3,
  from: ok[0] ? new Date(ok[0].wallMs).toISOString() : null,
  to: ok.length ? new Date(ok[ok.length - 1]!.wallMs).toISOString() : null,
  // block time of the posting slot minus Pyth's publish time, per distinct update: the posting delay plus the skew
  lagSecs: lag,
  perFeed: Object.fromEntries(
    ["SOL/USD", "BTC/USD", "ETH/USD"].map((feed) => [
      feed,
      stats([...updates].filter(([k]) => k.startsWith(`${feed}:`)).map(([, v]) => v)),
    ]),
  ),
  // the Clock sysvar against the block time of its own slot, and against the sampler's wall clock (to the second)
  clockMinusBlockTimeSecs: stats(ok.flatMap((l) => (typeof l.clockBt === "number" ? [l.clockTs! - l.clockBt] : []))),
  clockMinusWallSecs: stats(ok.map((l) => l.clockTs! - Math.floor(l.wallMs / 1_000))),
  // how old the newest update is when read: not a skew, the pusher's cadence
  ageSecs: stats(ok.flatMap((l) => Object.values(l.feeds!).flatMap((f) => (f.publishTime ? [l.clockTs! - f.publishTime] : [])))),
  underMargin: lag.maxAbs !== null && lag.maxAbs <= 60,
};
console.log(JSON.stringify(out, null, 2));

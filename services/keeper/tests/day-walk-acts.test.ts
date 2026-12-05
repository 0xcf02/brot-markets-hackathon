/**
 * Purpose: in stage 1 NOTHING of the day file acts (Sprint 54, lane qs, the keeper's day, stage 1; the red team's change 3). `state_stale`, `state_lost`,
 *          `state_unwritable`, `no_allowance`, `no_state`, `no_roll` and safe mode (`boots`) are words in /healthz and the minute line: they shut nothing and
 *          hold no listing. One walked day with sends (a guess pot whose first claim was hostile, counted, finalized and paid by the keeper) is walked in a
 *          world of its own for each word, with the day armed in the state that word names, and must send exactly what the plain day sends and count
 *          exactly what it counts, in every lane. Also: a Q call sent through another lane's client does NOT go unseen (the lanes' pins have teeth).
 * Version: 0.1.0
 * Sprint:  54 (lane qs, the keeper's day, stage 1). Needs target/deploy/brot_markets.so.
 */
import { beforeAll, describe, expect, test } from "bun:test";

import { setTime } from "../../../tests/brot/setup";
import type { Word } from "../src/call-day";
import { cleanDayAfter, contextOf, dayOfCtx, hostilePots, walk, world, type DayArms } from "./kit/day-kit";
import { fileText, memoryFile } from "./kit/day-files";

const HOURS = 5 * 3_600;
type At = { chainMs: number; day: number };
/** The plain day: a file a previous life left with its clean-stop mark, half a minute ago: whole, no word. */
const plainArms = ({ chainMs, day }: At): DayArms => ({ statePath: "day.json", io: memoryFile(fileText(day, chainMs - 30_000, { cleanStop: true })) });

/** One world, one hostile pot of three guesses, one walk of five hours of the clean day, an hour in; the day armed as `arms` says. */
async function scenario(arms: (at: At) => DayArms) {
  const { w, k, unreadable } = await world();
  const pots = await hostilePots(w, k, unreadable, 1, 3);
  const start = cleanDayAfter(w, pots) + 3_600n; // an hour into a clean UTC day
  setTime(w.client, start);
  const chainMs = Number(start) * 1_000;
  const ctx = contextOf(k, arms({ chainMs, day: Math.floor(chainMs / 86_400_000) }));
  const at = dayOfCtx(ctx).day.status().words;
  const day = await walk(w, k, ctx, start, { seconds: HOURS });
  return { day, at, words: dayOfCtx(ctx).day.status().words, ctx };
}

describe("a walked day with sends, with each word of the day in force", () => {
  let plain!: Awaited<ReturnType<typeof scenario>>;
  beforeAll(async () => void (plain = await scenario(plainArms)), 600_000);
  const variants: [string, Word, (at: At) => DayArms][] = [
    ["no allowance (KEEPER_DAY_CALLS unset)", "no_allowance", () => ({ allowance: null })],
    ["no state file configured", "no_state", () => ({ statePath: null })],
    ["a file that is lost (garbage)", "state_lost", () => ({ statePath: "day.json", io: memoryFile("{ not json") })],
    ["a file stale (written 600 s ago by a life with no clean stop)", "state_stale", ({ chainMs, day }) => ({ statePath: "day.json", io: memoryFile(fileText(day, chainMs - 600_000, { bootAtMs: chainMs - 3_600_000 })) })],
    ["a file that cannot be written", "state_unwritable", () => ({ statePath: "day.json", io: Object.assign(memoryFile(null), { broken: true }) })],
    ["a machine clock a day ahead with the chain right (no witness, N9)", "no_roll", ({ chainMs, day }) => ({ statePath: "day.json", io: memoryFile(fileText(day, chainMs - 100_000)), nowMs: (chain) => chain() + 86_400_000 })],
    ["a crash loop (the seventh short life)", "boots", ({ chainMs, day }) => ({ statePath: "day.json", io: memoryFile(fileText(day, chainMs - 10_000, { bootAtMs: chainMs - 40_000, shortLives: 6 })) })],
  ];

  test("the plain day sends, in the lanes the wiring gives each call, and says no word", () => {
    expect(plain.words).toEqual([]);
    expect(plain.day.sends).toBeGreaterThan(0);
    expect(plain.day.lanes.Q).toBeGreaterThan(0); // the pot's counts and payments
    expect(plain.day.lanes.F).toBeGreaterThan(0);
  });
  for (const [name, word, arms] of variants)
    test(`${name}: ${word} is a word, and the day's sends, calls and lanes are the plain day's`, async () => {
      const day = await scenario(arms);
      expect(day.at).toContain(word); // the word was in force from the first call
      expect(day.words).toContain(word); // and when the walk ended
      expect(day.day.sends).toBe(plain.day.sends);
      expect(day.day.total).toBe(plain.day.total);
      expect(day.day.by).toEqual(plain.day.by);
      expect(day.day.lanes).toEqual(plain.day.lanes);
    }, 600_000);
});

describe("the lanes' pins have teeth: a Q call through another lane's client is seen", () => {
  test("pots' work through the W client moves every Q call into W: the same calls and sends, the lanes differ", async () => {
    const plain = await scenario(plainArms);
    const bad = await scenario((at) => ({ ...plainArms(at), lanes: (l) => ({ ...l, Q: l.W }) }));
    expect(bad.day.total).toBe(plain.day.total);
    expect(bad.day.sends).toBe(plain.day.sends);
    expect(bad.day.lanes.Q).toBe(0);
    expect(bad.day.lanes.W).toBe(plain.day.lanes.W + plain.day.lanes.Q);
    expect(bad.day.lanes).not.toEqual(plain.day.lanes);
  }, 600_000);
});

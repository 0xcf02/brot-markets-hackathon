/**
 * Purpose: a pot's surfaces read nothing and show nothing while they are off (Sprint 50: "everything hidden while off", a
 *          test per surface), against a real config: the pages and the lists (`potSurfaceOpen`, `potListed`, `potVisible`),
 *          the creation box (`potBoxOpen`) and their reader (`potReader`, which reads at once and every 15 s only while a
 *          pot format is on and the surface is not frozen). Off: before the config is read, with the formats section
 *          unset, with F4 and F5 both off, for a public wallet while no source of a pot is public, and off devnet.
 *          Needs the SBF build. Filter: `bun test tests/ -t "a pot's hidden surfaces"`.
 * Version: 0.1.0
 * Sprint:  50 (lane qw)
 */
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";

import { potBoxOpen, potFormatsOn, potListed, potSurfaceOpen, potVisible } from "../../app/features/pot/gate";
import { POT_REFRESH_MS, potReader, potReading, type Timers } from "../../app/features/pot/poll";
import * as P from "../brot/program";
import { potWorld } from "../brot/questions-pot-kit";

async function configOf(o: { public?: boolean; formats?: number } = {}) {
  const w = await potWorld(o);
  const a = w.client.svm.getAccount(await P.configPda());
  if (!a.exists) throw new Error("no config");
  return { w, config: R.decodeGlobalConfig({ owner: a.programAddress, data: new Uint8Array(a.data) }) };
}
const F4 = 1 << R.Format.MultipleChoice;
const F5 = 1 << R.Format.Ranges;
const price = [R.SubjectSource.PythPrice];

function fakeTimers() {
  const runs: ((() => void) | null)[] = [];
  const timers: Timers = {
    every: (run, ms) => {
      expect(ms).toBe(POT_REFRESH_MS);
      runs.push(run);
      return runs.length - 1;
    },
    clear: (handle) => {
      runs[handle as number] = null;
    },
  };
  return { timers, tick: () => runs.forEach((run) => run?.()), live: () => runs.filter(Boolean).length };
}

describe("a pot's hidden surfaces", () => {
  test("the pages and the lists: nothing without the config, with both formats off, or for a format that is off", async () => {
    expect([potSurfaceOpen(null), potSurfaceOpen(undefined), potFormatsOn(null)]).toEqual([false, false, []]);
    const off = (await configOf({ formats: 0 })).config;
    expect([potSurfaceOpen(off), potFormatsOn(off), potBoxOpen(off, "anyone")]).toEqual([false, [], false]);
    expect(potListed(off, R.Format.MultipleChoice)).toBe(false);
    const f4 = (await configOf({ formats: F4 })).config;
    expect([potSurfaceOpen(f4), potFormatsOn(f4)]).toEqual([true, [R.Format.MultipleChoice]]);
    expect([potListed(f4, R.Format.MultipleChoice), potListed(f4, R.Format.Ranges)]).toEqual([true, false]);
    expect(potVisible(f4, { format: R.Format.Ranges, sources: price }, null)).toBe(false);
    const both = (await configOf({ formats: F4 | F5 })).config;
    expect(potFormatsOn(both)).toEqual([R.Format.MultipleChoice, R.Format.Ranges]);
    // Another format of the list is not a pot's: F2 and F3 alone leave every pot surface hidden.
    const cakes = (await configOf({ formats: (1 << R.Format.OverUnder) | (1 << R.Format.Duel) })).config;
    expect([potSurfaceOpen(cakes), potListed(cakes, R.Format.MultipleChoice)]).toEqual([false, false]);
  });

  test("the creation box and a public wallet: the source must be public, but for the house opener", async () => {
    const { config } = await configOf({ formats: F4, public: false });
    const house = String(config.roles.houseOpener);
    expect([potBoxOpen(config, "someone"), potBoxOpen(config, null), potBoxOpen(config, house)]).toEqual([
      false,
      false,
      true,
    ]);
    // An opener's view of a pot needs its sources public; an entrant's, only the format.
    const pot = { format: R.Format.MultipleChoice, sources: price };
    expect([potVisible(config, pot, "someone", "opener"), potVisible(config, pot, house, "opener")]).toEqual([
      false,
      true,
    ]);
    expect(potVisible(config, pot, "someone", "entrant")).toBe(true);
    const open = (await configOf({ formats: F4, public: true })).config;
    expect([potBoxOpen(open, "someone"), potVisible(open, pot, "someone", "opener")]).toEqual([true, true]);
  });

  test("the reader reads nothing while hidden or frozen, and at once and every 15 s while a pot format is on", async () => {
    const off = (await configOf({ formats: 0 })).config;
    const on = (await configOf({ formats: F4 })).config;
    let reads = 0;
    const t = fakeTimers();
    const reader = potReader(() => (reads += 1), t.timers);
    for (const [config, frozen] of [
      [null, false],
      [off, false],
      [on, true],
    ] as const) {
      reader.set(potReading(config, frozen));
      for (let i = 0; i < 10; i++) t.tick();
    }
    expect([reads, t.live()]).toEqual([0, 0]);
    reader.set(potReading(on));
    for (let i = 0; i < 4; i++) t.tick();
    expect([reads, t.live()]).toEqual([5, 1]);
    // Frozen or switched off again: the interval is cleared, and nothing more is read.
    reader.set(potReading(on, true));
    for (let i = 0; i < 4; i++) t.tick();
    expect([reads, t.live()]).toEqual([5, 0]);
    reader.set(potReading(off));
    expect(reads).toBe(5);
  });
});

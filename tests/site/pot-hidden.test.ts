/**
 * Purpose: a pot's surfaces read nothing and show nothing while they are off (Sprint 50: "everything hidden while off", a
 *          test per surface; and its fix round: the shapes the box offers, the lists' filter, the public view), against a real
 *          config: the pages and the lists (`potSurfaceOpen`, `potItemShown`, `potVisible`), the creation box (`potBoxOpen`,
 *          `potShapesOffered`, `openPlan`: each shape by its own format bit AND public source, nothing read for a hidden one) and
 *          their reader (`potReader`, which reads at once and every 15 s only while a pot format is on and the surface is not
 *          frozen). Off: before the config is read, with the formats section unset, with F4 and F5 both off, for a public wallet
 *          while its source is not public, and off devnet. Needs the SBF build.
 *          Filter: `bun test tests/ -t "a pot's hidden surfaces"`.
 * Version: 0.2.0 (the fix round)
 * Sprint:  50 (lane qw)
 */
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";

import {
  potBoxOpen,
  potFormatsOn,
  potItemShown,
  potShapesOffered,
  potSurfaceOpen,
  potVisible,
} from "../../app/features/pot/gate";
import { POT_REFRESH_MS, potReader, potReading, type Timers } from "../../app/features/pot/poll";
import { listedOf } from "../../app/features/pot/use-pot-lists";
import { openPlan } from "../../app/features/pot-open/plan";
import * as P from "../brot/program";
import { potWorld } from "../brot/questions-pot-kit";

async function configOf(o: { public?: boolean; formats?: number; sources?: number } = {}) {
  const w = await potWorld(o);
  const a = w.client.svm.getAccount(await P.configPda());
  if (!a.exists) throw new Error("no config");
  return { w, config: R.decodeGlobalConfig({ owner: a.programAddress, data: new Uint8Array(a.data) }) };
}
const F4 = 1 << R.Format.MultipleChoice;
const F5 = 1 << R.Format.Ranges;
const CLOCK = 1 << R.SubjectSource.Clock;
const price = [R.SubjectSource.PythPrice];
const named = (format: R.Format, source = "PythPrice") => ({
  format: R.Format[format] as string,
  subjects: [{ source }],
});
const listed = (config: R.GlobalConfig, format: R.Format, wallet = "anyone") =>
  potItemShown(config, named(format), wallet);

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
    expect(listed(off, R.Format.MultipleChoice)).toBe(false);
    const f4 = (await configOf({ formats: F4 })).config;
    expect([potSurfaceOpen(f4), potFormatsOn(f4)]).toEqual([true, [R.Format.MultipleChoice]]);
    expect([listed(f4, R.Format.MultipleChoice), listed(f4, R.Format.Ranges)]).toEqual([true, false]);
    expect(potVisible(f4, { format: R.Format.Ranges, sources: price }, null)).toBe(false);
    const both = (await configOf({ formats: F4 | F5 })).config;
    expect(potFormatsOn(both)).toEqual([R.Format.MultipleChoice, R.Format.Ranges]);
    // Another format of the list is not a pot's: F2 and F3 alone leave every pot surface hidden.
    const cakes = (await configOf({ formats: (1 << R.Format.OverUnder) | (1 << R.Format.Duel) })).config;
    expect([potSurfaceOpen(cakes), listed(cakes, R.Format.MultipleChoice)]).toEqual([false, false]);
    // Off devnet nothing of a pot shows, whatever the bits.
    expect([potFormatsOn(both, "mainnet"), potSurfaceOpen(both, "mainnet"), potBoxOpen(both, null, "mainnet")]).toEqual(
      [[], false, false],
    );
  });

  test("a page and a list show a pot on a source that is not public to the house opener only (the public view)", async () => {
    const { config } = await configOf({ formats: F4, public: false });
    const house = String(config.roles.houseOpener);
    const pot = { format: R.Format.MultipleChoice, sources: price };
    expect([potVisible(config, pot, "someone"), potVisible(config, pot, null), potVisible(config, pot, house)]).toEqual(
      [false, false, true],
    );
    expect([
      listed(config, R.Format.MultipleChoice, "someone"),
      listed(config, R.Format.MultipleChoice, house),
    ]).toEqual([false, true]);
    const open = (await configOf({ formats: F4, public: true })).config;
    expect([
      potVisible(open, pot, "someone"),
      potVisible(open, { ...pot, sources: [R.SubjectSource.Clock] }, "someone"),
    ]).toEqual([true, false]);
    // A pot that names no source is not shown: nothing says what it reads.
    expect(potVisible(open, { format: R.Format.MultipleChoice, sources: [] }, "someone")).toBe(false);
  });

  test("the creation box offers each shape only by its own format bit AND its own public source", async () => {
    const f4 = (await configOf({ formats: F4 })).config; // Pyth public, the Clock not
    expect(potShapesOffered(f4, "someone")).toEqual(["rises", "falls"]);
    const f5 = (await configOf({ formats: F5 })).config;
    expect(potShapesOffered(f5, "someone")).toEqual(["ranges"]);
    const f5clock = (await configOf({ formats: F5, sources: CLOCK })).config;
    expect(potShapesOffered(f5clock, "someone")).toEqual(["ranges", "slot"]);
    const both = (await configOf({ formats: F4 | F5, sources: CLOCK })).config;
    expect(potShapesOffered(both, "someone")).toEqual(["rises", "falls", "ranges", "slot"]);
    // No source public: nothing for a public wallet, every shape whose bit is on for the house opener.
    const closed = (await configOf({ formats: F4 | F5, public: false })).config;
    const house = String(closed.roles.houseOpener);
    expect([potShapesOffered(closed, "someone"), potShapesOffered(closed, null)]).toEqual([[], []]);
    expect(potShapesOffered(closed, house)).toEqual(["rises", "falls", "ranges", "slot"]);
    expect(potShapesOffered(null, house)).toEqual([]);
    expect(potShapesOffered(f4, "someone", "mainnet")).toEqual([]);
    const off = (await configOf({ formats: 0 })).config;
    expect([potBoxOpen(off, house), potBoxOpen(f4, "someone"), potBoxOpen(closed, "someone")]).toEqual([
      false,
      true,
      false,
    ]);
  });

  test("the box reads the live price or the pace only for a shape it offers, and only while the opener edits", async () => {
    const f4 = (await configOf({ formats: F4 })).config;
    // A draft left on a shape the config does not offer reads as the first shape that is: nothing of F5 is read.
    expect(openPlan(f4, "someone", "slot", "idle")).toMatchObject({
      shape: "rises",
      reading: true,
      exponent: false,
      pace: false,
    });
    expect(openPlan(f4, "someone", "ranges", "idle")).toMatchObject({ exponent: false, pace: false });
    const f5clock = (await configOf({ formats: F5, sources: CLOCK })).config;
    expect(openPlan(f5clock, "someone", "ranges", "idle")).toMatchObject({ exponent: true, pace: false });
    expect(openPlan(f5clock, "someone", "slot", "idle")).toMatchObject({ exponent: false, pace: true });
    // A refusal or a failure leaves it editable (and reading); a question under preparation, review or signature stands still.
    for (const step of ["refused", "failed", "declined", "unsure"])
      expect(openPlan(f5clock, "someone", "slot", step).reading).toBe(true);
    for (const step of ["preparing", "review", "sending", "landed"])
      expect(openPlan(f5clock, "someone", "slot", step)).toMatchObject({
        reading: false,
        exponent: false,
        pace: false,
      });
    // Nothing offered: nothing read.
    expect(openPlan(null, "someone", "rises", "idle")).toMatchObject({ offered: [], shape: null, reading: false });
  });

  test("a list never shows an item it cannot name, nor one its own page would hide", async () => {
    const f4 = (await configOf({ formats: F4 })).config;
    const items = [
      { id: "named", names: named(R.Format.MultipleChoice) },
      { id: "null names", names: null },
      { id: "no names", names: undefined },
      { id: "odd format", names: { format: "constructor", subjects: [{ source: "PythPrice" }] } },
      { id: "no subjects", names: { format: "MultipleChoice", subjects: [] } },
      { id: "odd source", names: { format: "MultipleChoice", subjects: [{ source: "toString" }] } },
      { id: "ranges while F5 is off", names: named(R.Format.Ranges) },
      { id: "clock while it is not public", names: named(R.Format.MultipleChoice, "Clock") },
    ];
    expect(listedOf(f4, items, "someone").map((i) => i.id)).toEqual(["named"]);
    expect(listedOf(null, items, "someone")).toEqual([]);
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

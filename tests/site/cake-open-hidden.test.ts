/**
 * Purpose: kind 19's creation box reads nothing while hidden and shows only what the program would open (Sprint 48's fix
 *          round: the diff audit's M1, the coordinator's M2, the red team's M2): with fake timers, its reader makes no
 *          read at all while bit 19 is off, while kind 19 is not public for a wallet that is not the house opener, with
 *          no config, or once a question is prepared, and reads at once and every 15 s only while open on the idle step;
 *          the box is closed and offers no shape to a public wallet while kind 19 is not public, and opens with every
 *          shape for the house opener; `cake_create`'s and the opening's checks before review say `SourceNotPublic`, as
 *          the opening would. Needs the SBF build (the devnet one). Filter: `bun test tests/ -t "kind 19's hidden box"`.
 * Version: 0.1.0
 * Sprint:  48 (lane qw, the fix round)
 */
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";

import { CAKE_REFRESH_MS, cakeReader, cakeReading, type Timers } from "../../app/features/cake-open/poll";
import { FIRST_DRAFT, questionOf, SHAPES } from "../../app/features/cake-open/question";
import { cakeBoxOpen, cakeRefusal, shapesOpen } from "../../app/features/cake-open/reads";
import * as P from "../brot/program";
import { cakeWorld } from "../brot/questions-cake-kit";

/** Fake timers: each interval kept, `tick()` runs every live one once. */
function fakeTimers() {
  const runs: ((() => void) | null)[] = [];
  const timers: Timers = {
    every: (run, ms) => {
      expect(ms).toBe(CAKE_REFRESH_MS);
      runs.push(run);
      return runs.length - 1;
    },
    clear: (handle) => {
      runs[handle as number] = null;
    },
  };
  return { timers, tick: () => runs.forEach((run) => run?.()), live: () => runs.filter(Boolean).length };
}

async function configOf(o: { public?: boolean } = {}) {
  const w = await cakeWorld(o);
  const a = w.client.svm.getAccount(await P.configPda());
  if (!a.exists) throw new Error("no config");
  const config = R.decodeGlobalConfig({ owner: a.programAddress, data: new Uint8Array(a.data) });
  const clock = w.client.svm.getClock();
  return { w, config, chain: { unixTimestamp: clock.unixTimestamp, slot: clock.slot, epoch: clock.epoch } };
}

describe("kind 19's hidden box", () => {
  test("no read at all while hidden or frozen; at once and every 15 s while open on the idle step", async () => {
    const { w, config } = await configOf({ public: false });
    const house = String(config.roles.houseOpener);
    const bitOff = {
      ...config,
      switches: { ...config.switches, kindsEnabled: config.switches.kindsEnabled & ~(1 << 19) },
    };
    let reads = 0;
    const t = fakeTimers();
    const reader = cakeReader(() => (reads += 1), t.timers);
    for (const [config_, wallet, frozen] of [
      [null, w.creator.address, false],
      [bitOff, house, false],
      [config, w.creator.address, false],
      [config, null, false],
      [config, house, true],
    ] as const) {
      reader.set(cakeReading(config_, wallet, frozen));
      for (let i = 0; i < 10; i++) t.tick();
    }
    expect([reads, t.live()]).toEqual([0, 0]);
    reader.set(cakeReading(config, house, false));
    for (let i = 0; i < 4; i++) t.tick();
    expect([reads, t.live()]).toEqual([5, 1]);
    reader.set(cakeReading(config, house, true));
    for (let i = 0; i < 4; i++) t.tick();
    expect([reads, t.live()]).toEqual([5, 0]);
  });

  test("not public: closed, no shape, SourceNotPublic for a public wallet; open for the house opener", async () => {
    const { w, config, chain } = await configOf({ public: false });
    const house = String(config.roles.houseOpener);
    expect([cakeBoxOpen(config, w.creator.address), cakeBoxOpen(config, house)]).toEqual([false, true]);
    expect(
      shapesOpen(
        config,
        SHAPES.map((s) => s.shape),
        w.creator.address,
      ),
    ).toEqual([]);
    expect(
      shapesOpen(
        config,
        SHAPES.map((s) => s.shape),
        house,
      ),
    ).toHaveLength(5);
    const built = questionOf(FIRST_DRAFT, chain, null);
    if (!("question" in built)) throw new Error("a gap");
    const world = { config, chain, pace: null };
    expect(cakeRefusal(built.question, world, [], w.creator.address)).toBe("SourceNotPublic");
    expect(cakeRefusal(built.question, world, [], house)).toBeNull();
    const open = await configOf();
    expect(cakeBoxOpen(open.config, open.w.creator.address)).toBe(true);
    expect(
      shapesOpen(
        open.config,
        SHAPES.map((s) => s.shape),
        open.w.creator.address,
      ),
    ).toHaveLength(5);
  });
});

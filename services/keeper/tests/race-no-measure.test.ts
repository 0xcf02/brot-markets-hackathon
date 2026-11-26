/**
 * Purpose: the keeper never sends a measure, or an absolute race's baseline, to a race or an F9 Clock Cake (Sprint 51, lane qs;
 *          lane qp's fix round makes `cake_record` refuse `what` 0 and 1 there, except a percent race's baseline): at every moment
 *          from the opening to long past the deadline, what is missing of a race is a percent subject's baseline and nothing else
 *          (an absolute race, a race on curves and F9's Clock subject miss no baseline and no measure at all), and the Cake duties,
 *          run on such Cakes across the same moments with a service that never touches, send nothing and post no proof for them,
 *          but for the one baseline of a percent race. The curves' stamps (`what` 2) and a touch (`what` 3) are other words.
 * Version: 0.1.0
 * Sprint:  51 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { Status, SubjectSource, type Cake } from "@brot/sdk/read";

import { cakeDuties, type CakeDutyDeps } from "../src/cake-duty";
import { createCakeMemory } from "../src/cake-memory";
import { bit, missingRecords } from "../src/cake-rules";
import { KEY } from "./kit/accounts";
import { fakeLanding } from "./kit/fake-landing";
import { when } from "./kit/crossing-kit";
import { DEADLINE, hermesOf, OPEN, race } from "./kit/race-fixture";
import { potCakeAddress } from "@brot/sdk/read";

const MOMENTS = [0n, 1n, 10n, 59n, 60n, 600n, 3_600n, 6_000n, 9_600n, 86_400n, 90_000n, 200_000n].map((s) => OPEN + s);
const curves = (): Cake => {
  const c = race();
  for (const s of c.subjects) (s as { source: number }).source = SubjectSource.DbcGraduation;
  return c;
};
const absolute = () => race();
/** An F9 Clock Cake (a slot far ahead): the crossing is its one record, the duties never send it a baseline or a measure. */
const f9 = (): Cake => when({ field: 0, n: 10n ** 12n, d: DEADLINE });
const percent = () => race({ fields: [1, 0], targets: [500n, 70_000n] });

describe("what a race and an F9 Clock Cake miss", () => {
  test("a race misses a percent subject's baseline and no measure, ever; an absolute race and F9 on the Clock miss nothing", () => {
    for (const now of MOMENTS) {
      expect(missingRecords(absolute(), now, 0n, true)).toEqual([]);
      expect(missingRecords(f9(), now, 0n, true)).toEqual([]); // the F9 Clock Cake's crossing is no baseline and no measure
      expect(missingRecords(percent(), now, 0n, true).map((m) => [m.subject, m.what])).toEqual([[0, 0]]);
      // Curves are stamped (what 2, recorded as a subject's measure): a stamp, never a baseline, and no price measure.
      expect(
        missingRecords(curves(), now, 0n, true).every((m) => m.what === 1 && m.source === SubjectSource.DbcGraduation),
      ).toBe(true);
    }
    // The baseline once recorded is not missing again, and a measure is never asked for.
    const done = race({ fields: [1, 0], targets: [500n, 70_000n], baselines: [0] });
    expect(MOMENTS.flatMap((now) => missingRecords(done, now, 0n, true))).toEqual([]);
    expect(bit(0, 0)).toBe(1);
  });
});

describe("what the Cake duties send to them", () => {
  async function run(cake: Cake, moments: bigint[]) {
    const owner = KEY(21);
    const cakeAt = await potCakeAddress(owner);
    const fake = fakeLanding();
    const landing = await fake.landing();
    const service = hermesOf(() => 1n); // a price that never reaches a target
    const posted: bigint[] = [];
    const deps: CakeDutyDeps = {
      ...{ memory: createCakeMemory(), alerter: null, price: { hermes: service.client } as never, log: () => {} },
      postProofs: async (_d, store, at, feeds) => {
        posted.push(at);
        for (const f of feeds) store.proofs.set(`${f}:${at}`, KEY(10));
        return { unproven: [], failed: null, wouldSend: false };
      },
    };
    let ms = 1_000_000;
    for (const now of moments) {
      ms += 3_600_000;
      const view = {
        chain: { unixTimestamp: now, slot: 10n, epoch: 0n },
        campaigns: [],
        metrics: new Map(),
        pots: [{ address: owner, pot: { status: Status.Open }, cakeAt, cake }],
      };
      await cakeDuties({ ...deps, nowMs: () => ms } as CakeDutyDeps, landing, view as never);
    }
    return { sent: fake.sent.length, simulated: fake.simulated.length, posted };
  }

  test("an absolute race, a race on curves and an F9 Clock Cake: nothing is sent and no proof posted while their book is open", async () => {
    const open = MOMENTS.filter((m) => m < DEADLINE);
    for (const cake of [absolute(), curves(), f9()]) {
      const r = await run(cake, open);
      expect([r.sent, r.posted]).toEqual([0, []]);
    }
  });

  test("a percent race: the one baseline, at the opening, and no measure at the deadline", async () => {
    const r = await run(
      percent(),
      MOMENTS.filter((m) => m < DEADLINE),
    );
    expect([...new Set(r.posted)]).toEqual([OPEN]); // a proof only for the baseline's moment, never the deadline's
  });
});

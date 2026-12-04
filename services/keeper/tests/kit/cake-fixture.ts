/**
 * Purpose: a Cake as the keeper's rules read it, built field by field (Sprint 47, lane qs; moved out of cake-rules.test.ts
 *          in Sprint 50's fix round so the tests that share it stay under 200 lines): the moments `O` and `D`, the grace
 *          `G`, `cake({ sources, recorded, stale, exp, state, format })` and `windows`.
 * Version: 0.1.0
 * Sprint:  47 (lane qs); 50
 */
import { CakeState, Format, SubjectSource, type Cake } from "@brot/sdk/read";

import { missingRecords } from "../../src/cake-rules";

export const D = 2_000_000n;
export const O = 1_000_000n;
export const G = 86_400;
export const feed = (n: number) => new Uint8Array(32).fill(n);
export const subject = (source: number, n: number) => ({
  source,
  field: 0,
  group: n,
  direction: 0,
  account: `Pool${n}`,
  feedId: feed(n),
});

export type CakeOver = Partial<{
  sources: number[];
  recorded: number;
  stale: number;
  exp: number;
  state: CakeState;
  format: Format;
  counterGraceSecs: number;
}>;
export function cake(o: CakeOver = {}) {
  const sources = o.sources ?? [SubjectSource.PythPrice, SubjectSource.PythPrice];
  const reserved = new Uint8Array(107);
  new DataView(reserved.buffer).setUint32(0, o.stale ?? 0, true);
  new DataView(reserved.buffer).setUint32(4, o.exp ?? 0, true);
  return {
    state: o.state ?? CakeState.Open,
    format: o.format ?? Format.OverUnder,
    subjectCount: sources.length,
    subjects: sources.map((s, i) => subject(s, i + 1)),
    recorded: o.recorded ?? 0,
    content: { opensAt: O, deadlineAt: D, epochStart: 10n, epochEnd: 12n },
    priceGraceSecs: G,
    counterGraceSecs: o.counterGraceSecs ?? 300,
    flags: 0,
    reserved,
    ownerTag: 2,
    owner: "Campaign",
    createdAt: O,
    createdSlot: 500n,
  } as unknown as Cake;
}
export const windows = (c: Cake, now: bigint, epoch = 0n) => missingRecords(c, now, epoch).map((m) => m.window);

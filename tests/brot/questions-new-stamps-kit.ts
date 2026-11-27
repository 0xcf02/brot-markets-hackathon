/**
 * Purpose: what the LiteSVM tests of Sprint 51's three house demonstrations on Meteora DBC curves share (questions 87, 91 and
 *          95): the captured stage-0 pool written as a graduated curve, the ascending curves a canonical question names, the pot
 *          opened by the house, and a curve graduated and recorded as `cake_record` `what` 2 reads it.
 * Version: 0.1.0
 * Sprint:  51 (a race, when, how many and a ranking)
 */
import { generateKeyPairSigner, type Address } from "@solana/kit";

import { cakeRecordIx } from "./questions-cake-flow";
import { addressBytes, ask, openPot, PotFormat, potWorld, readPot, ZERO } from "./questions-pot-kit";
import { setFixture } from "./readers";
import { fundedWallet, now, send } from "./setup";
import { usdcBaker } from "./usdc-support";

export const FORMATS = (1 << 2) | (1 << PotFormat.Race) | (1 << PotFormat.When) | (1 << PotFormat.HowMany);
export const AT = { migrationProgress: 308, finishCurveTimestamp: 344 } as const;
export const DAY = 86_400n;
export type World = Awaited<ReturnType<typeof potWorld>>;

/** The captured stage-0 pool at `at`, with a completed curve's stage and stamp written over it. */
export function writeCurve(w: World, at: Address, c: { stage?: number; stamp?: bigint } = {}) {
  setFixture(w.client, "dbc-pool-stage0", {
    at,
    mutate: (_: Uint8Array, view: DataView) => {
      if (c.stage !== undefined) view.setUint8(AT.migrationProgress, c.stage);
      if (c.stamp !== undefined) view.setBigUint64(AT.finishCurveTimestamp, c.stamp, true);
    },
  });
}

/** `n` curves on their way, in the ascending address order the canonical question wants. */
export async function curves(w: World, n: number) {
  const made = await Promise.all(Array.from({ length: n }, async () => (await generateKeyPairSigner()).address));
  made.sort((a, b) => Buffer.compare(addressBytes(a), addressBytes(b)));
  for (const at of made) writeCurve(w, at);
  return made;
}

export type Kind = "race" | "when" | "count";
export async function opened(
  kind: Kind,
  o: { usdc?: boolean; n?: number; bounds?: bigint[]; edges?: bigint[]; before?: (w: World) => void } = {},
) {
  const w = await potWorld({ formats: FORMATS });
  o.before?.(w);
  const n = o.n ?? (kind === "race" ? 2 : kind === "when" ? 1 : 4);
  const list = await curves(w, n);
  const operator = (await generateKeyPairSigner()).address;
  const t = now(w.client);
  const bounds = o.bounds ?? [t + 2n * DAY, t + 4n * DAY];
  const edges = o.edges ?? [1n, 3n];
  const shape =
    kind === "race"
      ? { format: PotFormat.Race, answerCount: n + 1, marks: list.map(() => ({ field: 0 })) }
      : kind === "when"
        ? { format: PotFormat.When, answerCount: bounds.length + 2, values: bounds, marks: [{ field: 0 }] }
        : { format: PotFormat.HowMany, answerCount: edges.length + 1, values: edges };
  const a = ask(w, { curves: list, usdc: o.usdc, operators: [operator, ZERO], ...shape });
  const at = await openPot(w, a, "house", { extra: list });
  return { w, at, list, a, t, bounds, deadline: at.sent.ok ? (readPot(w, at.pot).deadline_at as bigint) : 0n };
}
export type Opened = Awaited<ReturnType<typeof opened>>;

/** Graduates curve `i` at `stamp`, and records it. */
export async function graduate(o: Opened, i: number, stamp: bigint) {
  writeCurve(o.w, o.list[i]!, { stage: 1, stamp });
  return send(o.w, [cakeRecordIx(o.at.cake, o.at.pot, 2, 1 << i, [o.list[i]!])]);
}
export const baker = (w: World, usdc: boolean) => (usdc ? usdcBaker(w) : fundedWallet(w, 1_000n));

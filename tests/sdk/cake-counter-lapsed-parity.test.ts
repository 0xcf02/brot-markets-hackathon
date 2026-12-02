/**
 * Purpose: the SDK's `cakeVoidNow` against `cake_resolve` on a counter duel (the Sprint 54 train's delta red team, L1): the Cake's
 *          counter arm of `lapsed` (instructions/cakes/outcome.rs: a counter's baseline never lapses, its measure's window closes
 *          `counter_grace_secs` after the deadline) has its mirror in `cakeLapsed`. Three moments, each fed to the binary and to
 *          the SDK from the same LiteSVM world, the SDK at the cluster's epoch too (the program reads no epoch on a counter): at the
 *          opening and 10 s into the grace the program says `NotResolvableYet` and the SDK no void; 301 s after the deadline with no
 *          record the program voids `MissedWindow` and so does the SDK. Needs the SBF build. Filter:
 *          `bun test tests/ -t "a counter duel's lapsed window"`.
 * Version: 0.1.0
 * Sprint:  54 (the train's fix round)
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";

import * as R from "@brot/sdk/read";

import * as P from "../brot/program";
import { cakeResolveIx, later, openCake } from "../brot/questions-cake-flow";
import { Format, onGrid, Source, type CakeAsk } from "../brot/questions-cake-kit";
import { readCake } from "../brot/questions-cake-read";
import { addresses, counterWorld, OPERATORS, setDamm, WSOL } from "../brot/questions-counters-kit";
import { expectOk, now, send, type World } from "../brot/setup";

const WEEK = 7n * 86_400n;
const raw = (w: World, at: Address) => {
  const a = w.client.svm.getAccount(at);
  if (!a.exists) throw new Error(`no account at ${at}`);
  return { address: at, owner: a.programAddress as string, data: new Uint8Array(a.data) };
};
/** What the SDK says of the Cake as it stands at the world's clock, with `epoch` the cluster's. */
const sdkSays = (w: World, cake: Address, epoch: bigint) =>
  R.cakeVoidNow(R.viewCake(raw(w, cake)), w.client.svm.getClock().unixTimestamp, epoch);

describe("a counter duel's lapsed window: the SDK's cakeVoidNow beside cake_resolve", () => {
  test("at the opening, 10 s into the grace, and 301 s after the deadline with no record", async () => {
    const w = await counterWorld();
    const [a, b] = await addresses(2);
    setDamm(w, a!, { lpA: 1_000n });
    setDamm(w, b!, { lpA: 2_000n });
    const ask: CakeAsk = {
      format: Format.Duel,
      subjects: [
        { source: Source.DammV2Fees, field: 0, group: 0, pool: a },
        { source: Source.DammV2Fees, field: 0, group: 1, pool: b },
      ],
      deadlineAt: onGrid(now(w.client) + WEEK),
      mint: WSOL,
      operators: OPERATORS,
    };
    const o = await openCake(w, ask, "house");
    expectOk(o.sent);
    expect(R.viewCake(raw(w, o.cake)).counterGraceSecs).toBe(300);
    const program = async () => {
      const sent = await send(w, [cakeResolveIx(o.cake, o.campaign)]);
      return sent.ok
        ? `void ${readCake(w, o.cake).void_reason}`
        : (R.errorName(sent.code ?? -1) ?? `code ${sent.code}`);
    };
    // A real cluster's epoch is never 0: the program reads none on a counter, the old SDK arm read the (zero) epochs.
    for (const epoch of [0n, 950n]) expect(sdkSays(w, o.cake, epoch)).toBeNull();
    expect(await program()).toBe("NotResolvableYet");
    later(w, ask.deadlineAt + 10n - now(w.client));
    for (const epoch of [0n, 950n]) expect(sdkSays(w, o.cake, epoch)).toBeNull();
    expect(await program()).toBe("NotResolvableYet");
    later(w, ask.deadlineAt + 301n - now(w.client));
    for (const epoch of [0n, 950n]) expect(sdkSays(w, o.cake, epoch)).toBe(R.VoidReason.MissedWindow);
    expect(await program()).toBe(`void ${P.VoidReason.MissedWindow}`);
  });
});

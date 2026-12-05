/**
 * Purpose: the claim every `pot_guess_recount` carries (src/guess-recount-claim.ts; Sprint 53, the pair pass, decision D2): the keeper sends the radius
 *          the SDK's one function gives from the public data in EVERY recount, read once for the pot and kept while its passes run; a step that carries
 *          one already, or is not a recount, is left alone and reads nothing; a failed read keeps the recount out of the round (said `claim_unread`
 *          after three, on the recount's own counter) and after an hour the claim 0 goes, said `claim_zero`; the builder is never asked for a recount
 *          without its claim (its default of 0 is not relied on); and the claim lives on while the pot's pass runs or has failed, and no longer.
 * Version: 0.1.0
 * Sprint:  53 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { CakeState, Format } from "@brot/sdk/read";

import { createCakeMemory } from "../src/cake-memory";
import { claimKey, claimsHeld, pruneClaims, type ClaimReader } from "../src/guess-radius";
import { withRecountClaims } from "../src/guess-recount-claim";
import { GUESS_CONFIRMED, GUESS_FAILED, GUESS_RUNNING } from "../src/guess-plan";
import type { PotStep } from "../src/pot-plan";
import { buildPotStep } from "../src/pot-usdc";

const POT = "SysvarC1ock11111111111111111111111111111111";
const CAKE = "SysvarRent111111111111111111111111111111111";
const M = 150n;
const potAt = (guessState = GUESS_FAILED, state = CakeState.Resolved) => ({
  address: POT,
  cakeAt: CAKE,
  pot: { guessState },
  cake: { format: Format.Guess, state, records: [{ measure: M }], content: { opensAt: 100n } },
});
const at = (guessState = GUESS_FAILED, state = CakeState.Resolved) => potAt(guessState, state) as never;
const recount: PotStep = { kind: "guessRecount", pot: POT as never };
const tally: PotStep = { kind: "tally", pot: POT as never, baker: "B" as never, answer: 0, from: 0, to: 1 };
// four counting wallets (the stake is the pot's minimum, 10) at distances 5, 5, 20 and 30: a tenth of four is one, so the right radius is 5
const entry = (guess: bigint) => ({ guess, amount: 10n });
const reader = (count: { n: number }): ClaimReader => async () => (count.n++, { countMin: 10n, entries: [155n, 145n, 170n, 120n].map(entry) });
const rig = () => {
  const [memory, alerts, logs] = [createCakeMemory(), [] as string[], [] as string[]];
  const deps = { memory, alerter: { alert: (kind: string, key: string, d: Record<string, unknown>) => alerts.push(`${kind}:${key}:${d.stage}`) > 0 }, log: (e: string) => void logs.push(e) };
  return { memory, alerts, logs, deps: deps as never };
};

describe("every recount carries the claim", () => {
  test("the SDK's right radius, read once for the pot however many recounts follow", async () => {
    const { deps, memory } = rig();
    const count = { n: 0 };
    const first = await withRecountClaims(deps, {} as never, at(), [recount, tally], 1_000, null, reader(count));
    expect(first).toEqual([{ ...recount, radius: 5n }, tally]);
    await withRecountClaims(deps, {} as never, at(), [recount], 2_000, null, reader(count));
    expect(count.n).toBe(1); // the second pass of the same pot reads nothing
    expect(claimsHeld(memory)).toEqual([claimKey(POT, 100n)]);
  });

  test("a recount that carries a claim, and a round with none, read nothing", async () => {
    const { deps } = rig();
    const count = { n: 0 };
    const own = { ...recount, radius: 9n };
    expect(await withRecountClaims(deps, {} as never, at(), [own, tally], 1_000, null, reader(count))).toEqual([own, tally]);
    expect(await withRecountClaims(deps, {} as never, at(), [tally], 1_000, null, reader(count))).toEqual([tally]);
    expect(count.n).toBe(0);
  });

  test("a failed read leaves the recount out of the round, says claim_unread after three, and after an hour sends the claim 0 and says claim_zero", async () => {
    const { deps, alerts, logs } = rig();
    const bad: ClaimReader = async () => {
      throw new Error("a partial read");
    };
    const hour = 3_600_000;
    for (const [i, ms] of [1_000, 2_000, 3_000].entries()) {
      // the recount's own back-off is the memory's: each try is a day apart in machine time here, so every one is allowed
      expect(await withRecountClaims(deps, {} as never, at(), [recount], ms * 1_000, null, bad)).toEqual([]);
      expect(logs.filter((e) => e === "guess-claim")).toHaveLength(i + 1);
    }
    expect(alerts).toEqual([`guess_pass:${CAKE}:claim_unread:recount:claim_unread`]);
    const late = await withRecountClaims(deps, {} as never, at(), [recount], 3_000_000 + hour + 1_000_000, null, bad);
    expect(late).toEqual([{ ...recount, radius: 0n }]);
    expect(alerts).toContain(`guess_pass:${CAKE}:claim_zero:recount:claim_zero`);
  });

  test("the builder is never asked for a recount without its claim", async () => {
    await expect(buildPotStep(recount, null)).rejects.toThrow("without its claim");
    const built = await buildPotStep({ ...recount, radius: 5n }, null);
    const data = built.data as Uint8Array;
    expect([data.length, new DataView(data.buffer, data.byteOffset).getBigInt64(data.length - 16, true)]).toEqual([17, 5n]); // tag byte, then the i128's low half
  });
});

describe("the claim is kept while the pot's passes run or have failed", () => {
  test("a resolved pot keeps it in state 1 and 2, drops it once confirmed; an open Cake keeps it; a gone pot loses it", async () => {
    const { deps, memory } = rig();
    await withRecountClaims(deps, {} as never, at(), [recount], 1_000, null, reader({ n: 0 }));
    const pots = (state: number, cake = CakeState.Resolved) => [{ address: POT, cake: potAt(state, cake).cake as never, pot: { guessState: state } }];
    for (const state of [GUESS_RUNNING, GUESS_FAILED]) {
      pruneClaims(memory, pots(state));
      expect(claimsHeld(memory)).toEqual([claimKey(POT, 100n)]);
    }
    pruneClaims(memory, pots(GUESS_CONFIRMED));
    expect(claimsHeld(memory)).toEqual([]);
  });
});

/**
 * Purpose: the site's credit opening goes with the opening's compute-unit limit (Sprint 56's fix round, red team M1 of the whole-family review):
 *          it reads the compiled feed list as a paid opening does, so on a mainnet feed deep in the list it needs more than the 200,000 a
 *          transaction gets by default. `prepareCreditOpening` puts `SetComputeUnitLimit` of `OPENING_COMPUTE_UNITS` first, the summary reads it
 *          (a limit alone costs nothing), the act is still trusted and passes its simulation, and the bytes the wallet signs carry the limit.
 * Version: 0.1.0
 * Sprint:  56 (lane qc)
 */
import { afterEach, describe, expect, test } from "bun:test";
import { createSolanaRpc } from "@solana/kit";
import { OPENING_COMPUTE_UNITS } from "@brot/sdk/tx";

import { prepareCreditOpening, type CreditArgs } from "../../app/features/open-campaign/credit-act";
import { grant, rolesWorld } from "../brot/free-openings";
import { openArgs } from "../brot/opening";
import * as P from "../brot/program";
import { expectOk } from "../brot/setup";
import { startFakeChain, type FakeChain } from "./fake-chain";

let chain: FakeChain | null = null;
afterEach(() => chain?.close());

describe("the credit opening's compute-unit limit", () => {
  test("it leads the message the wallet signs, and the act stays trusted and passing", async () => {
    const w = await rolesWorld();
    chain = startFakeChain(w);
    const rpc = createSolanaRpc(chain.url);
    expectOk(await grant(w, w.authority, w.kol.address, { loaf: 1, batch: 0, bakery: 0 }));
    const args = {
      ...openArgs(w),
      kind: P.ReaderKind.PriceTouch,
      direction: P.Direction.Above,
      epoch: 0n,
      maxLamports: 0n,
      expectedParamsVersion: 0,
    } as unknown as CreditArgs;
    const act = await prepareCreditOpening({ rpc, wallet: w.kol.address, args, gridSecs: null, deploySlot: undefined });
    expect([act.trusted, act.ok]).toEqual([true, true]);
    expect(act.lines).toContain(`1. Compute-unit limit ${OPENING_COMPUTE_UNITS}`); // the first of the instructions, as the SDK's own preparation reads
    // SetComputeUnitLimit: the instruction's tag 2 and the limit as a little-endian u32, inside the signed bytes.
    const limit = new Uint8Array(5);
    limit[0] = 2;
    new DataView(limit.buffer).setUint32(1, OPENING_COMPUTE_UNITS, true);
    const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
    expect(hex(act.messageBytes)).toContain(hex(limit));
  });
});

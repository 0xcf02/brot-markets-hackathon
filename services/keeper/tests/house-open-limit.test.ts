/**
 * Purpose: a house opening is simulated under the opening's compute-unit limit (Sprint 56, item 10 [FD 2026-12-04]): its cost grows with its
 *          feed's place in the compiled list and passes the 200,000 a simulation gets by default on the last feeds of mainnet's list, so the
 *          keeper's landing puts the SDK's `SetComputeUnitLimit` LAST in the message it simulates (no instruction's index moves), for an item of
 *          kind `houseOpen` only; a settlement step is simulated as before.
 * Version: 0.1.0
 * Sprint:  56 (lane qc)
 */
import { describe, expect, test } from "bun:test";
import { openingComputeLimit, OPENING_COMPUTE_UNITS } from "@brot/sdk/tx";
import { PROGRAM_ID } from "@brot/sdk/read";

import { landItems } from "../src/landing";
import { fakeLanding } from "./kit/fake-landing";

const ix = { programAddress: PROGRAM_ID, accounts: [], data: new Uint8Array([9, 9, 9]) };

describe("the keeper simulates a house opening under the opening's limit", () => {
  test("only an item of kind houseOpen carries it, in the message it simulates", async () => {
    const limit = new Uint8Array(openingComputeLimit().data!);
    expect(limit.length).toBe(5);
    expect(new DataView(limit.buffer).getUint32(1, true)).toBe(OPENING_COMPUTE_UNITS);
    const fake = fakeLanding();
    const landing = await fake.landing();
    await landItems(landing, [{ key: "open", kind: "houseOpen", ix }]);
    expect(fake.count(fake.simulated, limit)).toBeGreaterThan(0);
    const other = fakeLanding();
    await landItems(await other.landing(), [{ key: "settle", kind: "settleEntry", ix }]);
    expect(other.count(other.simulated, limit)).toBe(0);
  });
});

/**
 * Purpose: a house opening is simulated under the opening's compute-unit limit (Sprint 56, item 10 [FD 2026-12-04]): its cost grows with its
 *          feed's place in the compiled list and passes the 200,000 a simulation gets by default on the last feeds of mainnet's list, so the
 *          keeper's landing puts the SDK's `SetComputeUnitLimit` LAST in the message it simulates (no instruction's index moves), for an item of
 *          kind `houseOpen` only; a settlement step is simulated as before.
 * Version: 0.2.0 (the fix round: the limit counts each opening of a batch)
 * Sprint:  56 (lane qc)
 */
import { describe, expect, test } from "bun:test";
import { openingComputeLimit, OPENING_COMPUTE_UNITS } from "@brot/sdk/tx";
import { PROGRAM_ID } from "@brot/sdk/read";

import { landItems } from "../src/landing";
import { openingTail } from "../src/landing-limit";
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

  test("a batch's limit counts each opening and each other instruction (red team L3), at most the transaction's 1,400,000", async () => {
    const units = (kinds: string[]) => {
      const [tail] = openingTail(kinds);
      return tail ? new DataView(new Uint8Array(tail.data!).buffer).getUint32(1, true) : null;
    };
    expect(units(["settleEntry", "settleEntry"])).toBeNull();
    expect(units(["houseOpen"])).toBe(OPENING_COMPUTE_UNITS);
    expect(units(["houseOpen", "houseOpen"])).toBe(2 * OPENING_COMPUTE_UNITS);
    expect(units(["houseOpen", "settleEntry"])).toBe(OPENING_COMPUTE_UNITS + 200_000);
    expect(units(Array(6).fill("houseOpen"))).toBe(1_400_000);
    // The message a batch of two openings is simulated as holds 600,000, not 300,000.
    const fake = fakeLanding();
    await landItems(await fake.landing(), [
      { key: "a", kind: "houseOpen", ix },
      { key: "b", kind: "houseOpen", ix },
    ]);
    const two = new Uint8Array(openingComputeLimit(2 * OPENING_COMPUTE_UNITS).data!);
    expect(fake.count(fake.simulated, two)).toBeGreaterThan(0);
    expect(fake.count(fake.simulated, new Uint8Array(openingComputeLimit().data!))).toBe(0);
  });
});

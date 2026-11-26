/**
 * Purpose: a DBC curve's stamp (question 68; Sprint 50, lane qs, after lane qp's `cake_record` `what` 2), pure: the stamp
 *          has no baseline and its window opens at the deadline and closes with the price grace, the Cake decided once every
 *          stamp is recorded or the grace has passed; the keeper's instruction is the SDK's measure record with its `what` byte
 *          set to 2, equal byte for byte to the Codama client's `cake_record` of `what` 2 with the curve after the four slots.
 * Version: 0.1.0
 * Sprint:  50 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { address } from "@solana/kit";
import { cakeAddress, PROGRAM_ID, SubjectSource } from "@brot/sdk/read";

import { getCakeRecordInstruction } from "../../../packages/sdk/src/idl/generated/instructions";
import { cakeStampIx } from "../src/cake-ix";
import { bit, cakeDecidable, missingRecords } from "../src/cake-rules";
import { cake, D, G } from "./kit/cake-fixture";

const five = Array.from({ length: 5 }, () => SubjectSource.DbcGraduation);

describe("a curve's stamp in the keeper's rules", () => {
  test("a measure only, due from the deadline to the end of the price grace, lapsed after", () => {
    const c = cake({ sources: five });
    const rows = (now: bigint) => missingRecords(c, now, 0n, true).map((m) => [m.subject, m.what, m.window]);
    expect(rows(D - 1n)).toEqual([0, 1, 2, 3, 4].map((i) => [i, 1, "later"]));
    expect(rows(D)).toEqual([0, 1, 2, 3, 4].map((i) => [i, 1, "due"]));
    expect(rows(D + BigInt(G) + 1n).map((r) => r[2])).toEqual(Array(5).fill("lapsed"));
  });

  test("the Cake is decided once every stamp is made or the grace is over, never earlier", () => {
    const stamps = (n: number) => Array.from({ length: n }, (_, i) => bit(i, 1)).reduce((a, b) => a | b, 0);
    expect(cakeDecidable(cake({ sources: five, recorded: stamps(2) }), D + 10n, 0n, true)).toBe(false);
    expect(cakeDecidable(cake({ sources: five, recorded: stamps(5) }), D + 10n, 0n, true)).toBe(true);
    expect(cakeDecidable(cake({ sources: five, recorded: stamps(2) }), D + BigInt(G) + 1n, 0n, true)).toBe(true);
  });
});

describe("a kind 19 Cake never stamps", () => {
  test("a curve in a kind 19 Cake stays never due: the program refuses what 2 there", () => {
    const c = cake({ sources: five });
    expect(missingRecords(c, D, 0n).every((m) => m.window === "later")).toBe(true);
    expect(cakeDecidable(c, D + BigInt(G) + 1n, 0n)).toBe(false);
  });
});

describe("the stamp instruction", () => {
  test("is the Codama client's cake_record of what 2, the curve after the four slots", async () => {
    const [owner, curve] = [
      address("8hVuTo69CRiKdbbMDTKhymnXXAVi6zqCikLz4EuDZbjo"),
      address("AGnCQMX3eoZG1qRE5XesNfZuecTDTHUFu6LysesB46tT"),
    ];
    const cakeAt = await cakeAddress(owner);
    const mine = await cakeStampIx(cakeAt, owner, 1 << 3, [curve]);
    const codama = getCakeRecordInstruction(
      { cake: cakeAt, owner, what: 2, subjects: 1 << 3, at: 0n },
      { programAddress: PROGRAM_ID },
    );
    expect(Array.from(mine.data ?? [])).toEqual(Array.from(codama.data ?? []));
    expect(mine.accounts?.map((a) => a.address)).toEqual([...(codama.accounts ?? []).map((a) => a.address), curve]);
  });
});

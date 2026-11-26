/**
 * Purpose: what exists is untouched (Sprint 51's fix round, item 8): the question key of a kind 19 Cake and of an F4 and an F5 pot is,
 *          byte for byte, what it was at `c9470a6f`. The proof is the vectors the program's own Rust test replays, which this lane
 *          never wrote: `tests/vectors/cake-question-keys.json` (kind 19: 53, 54, 55, F2 on a yield, SOL and USDC) and
 *          `tests/vectors/pot-question-keys.json` (the pot's six questions, F4 in SOL and USDC and F5), pinned here by their SHA-256 at
 *          `c9470a6f`, so a vector edited to agree with a changed key fails; `cake-key.test.ts` and `pot-key.test.ts` replay every
 *          one of them through the SDK. And a kind 19 Cake stores no marks, so a caller's `field` or `direction` never reaches its key
 *          (the diff audit's L8). Needs no binary.
 *          Filter: `bun test tests/ -t "what exists is untouched"`.
 * Version: 0.1.0
 * Sprint:  51 (lane qw, the fix round)
 */
import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import * as R from "@brot/sdk/read";

const sha = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex");

describe("what exists is untouched: the question keys", () => {
  test("the key vectors are the ones committed at c9470a6f", () => {
    expect(sha("tests/vectors/cake-question-keys.json")).toBe(
      "d347cad66bcca47f94c4c6c0895b85e758cd6247caa72e00a293e421607acec4",
    );
    expect(sha("tests/vectors/pot-question-keys.json")).toBe(
      "e30f48ac3517e609f8cd4e7a071cc6314a880835457228c7306fe62eec6e3e17",
    );
  });

  test("a kind 19 Cake stores no marks: a caller's field or direction never reaches its subject or its key", () => {
    const base = {
      format: R.Format.Duel,
      subjects: [
        { source: R.SubjectSource.PythPrice, group: 0, feedIndex: 3 },
        { source: R.SubjectSource.PythPrice, group: 1, feedIndex: 1 },
      ],
      deadlineAt: 1_800_604_800n,
    };
    const marked = {
      ...base,
      subjects: base.subjects.map((s) => ({ ...s, field: 1, direction: R.Direction.Below })),
    } as unknown as R.CakeQuestion;
    const stored = R.storedSubjects(marked, "devnet");
    expect(stored.map((s) => [s.field, s.direction])).toEqual([
      [undefined, undefined],
      [undefined, undefined],
    ]);
    const now = 1_800_000_123n;
    expect(R.bytesToHex(R.cakeKeyOf(marked, now, "devnet"))).toBe(R.bytesToHex(R.cakeKeyOf(base, now, "devnet")));
  });
});

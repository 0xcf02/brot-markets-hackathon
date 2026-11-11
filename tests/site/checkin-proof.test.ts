/**
 * Purpose: a check-in campaign's page and card readings (the seventh kind, CheckinMirror), on the real devnet record of
 *          IslandDAO V5 (tests/fixtures/checkin-mirror-record-devnet.bin): the day's count is the value read now; YES
 *          once it reaches the target; NO only once the mirror saw the day end, nothing decided before.
 * Version: 0.1.0
 * Sprint:  the IslandDAO check-in mirror (2026-11-09)
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { ReaderKind, SPL_RECORD_PROGRAM, type Campaign, type FetchedAccount } from "@brot/sdk/read";

import { proofOf } from "../../app/features/campaign-page/proof";
import { readingOf } from "../../app/features/campaigns/readings";
import type { Card } from "../../app/features/campaigns/model";

const RECORD = "CUA6UU2zbM9ZZeWyF1nR2uMpG6zEPM4XJ3epsvgQKwWB";
const HEADER = 33;
const DAY = 5;
const bytes = readFileSync(`${import.meta.dir}/../fixtures/checkin-mirror-record-devnet.bin`);
const start = Buffer.from(bytes).readBigUInt64LE(HEADER + 65);
const deadlineAt = start + BigInt(DAY + 1) * 86_400n;

/** The record with day 5's count and the mirror's last observation written over it. */
function record(count: number, observed: bigint): FetchedAccount {
  const data = Buffer.from(bytes);
  data.writeUInt16LE(count, HEADER + 112 + 34 * DAY);
  data.writeBigInt64LE(observed, HEADER + 96);
  return { owner: SPL_RECORD_PROGRAM, data: new Uint8Array(data), lamports: 1n } as unknown as FetchedAccount;
}

const campaign = {
  kind: ReaderKind.CheckinMirror,
  metricAccount: RECORD,
  target: 50n,
  direction: 0,
  epoch: 0n,
  deadlineAt,
  feedId: new Uint8Array(32),
} as unknown as Campaign;
const card = { kind: "CheckinMirror", target: 50n, deadlineAt, metricAccount: RECORD } as unknown as Card;
const chain = { slot: 1n, unixTimestamp: deadlineAt - 3_600n } as never;

describe("a check-in campaign's reading", () => {
  test("the day's count, YES at the target, NO only once the mirror saw the day end", () => {
    const cases: [number, bigint, "YES" | "NO" | null][] = [
      [28, deadlineAt - 3_600n, null],
      [50, deadlineAt - 3_600n, "YES"],
      [49, deadlineAt - 1n, null],
      [49, deadlineAt + 30n, "NO"],
    ];
    for (const [count, observed, verdict] of cases) {
      expect(proofOf(campaign, record(count, observed), chain)).toMatchObject({
        kind: "checkins",
        value: BigInt(count),
        ifReadNow: verdict,
        problem: null,
      });
      expect(readingOf(card, record(count, observed))).toMatchObject({ value: BigInt(count), ifReadNow: verdict });
    }
  });

  test("a record not written by the mirror's key is a refusal, never a value", () => {
    const forged = record(60, deadlineAt);
    forged.data[1] ^= 1;
    expect(proofOf(campaign, forged, chain)).toMatchObject({ value: null, problem: "MirrorAuthorityMismatch" });
    expect(readingOf(card, forged)).toBeNull();
  });
});

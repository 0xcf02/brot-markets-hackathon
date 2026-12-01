/**
 * Purpose: the day file in memory for the walks (Sprint 54, lane qs, the keeper's day, stage 1): an injected file (day-life.ts's `memoryIo`, here `memoryFile`) that can be seeded with the
 *          file a previous life left, or made unwritable, so a walked day starts in each state the file can put it in (stale, lost, a day behind,
 *          unwritable, a crash loop) without a disk.
 * Version: 0.1.0
 * Sprint:  54 (lane qs, the keeper's day, stage 1)
 */
import { PROGRAM_ID } from "@brot/sdk/read";

import { emptyLanes } from "../../src/call-day";
import { FILE_VERSION, type DayFileData } from "../../src/day-file";

export { memoryIo as memoryFile } from "./day-life";

/** The text of a file a previous life wrote at `writtenAtMs` (all other fields as a quiet life leaves them, `o` over them). */
export function fileText(day: number, writtenAtMs: number, o: Partial<DayFileData> = {}): string {
  const data: DayFileData = {
    ...{ version: FILE_VERSION, program: PROGRAM_ID, cluster: "devnet", day, used: 500, lanes: { ...emptyLanes(), F: 500 }, r: null, rAtMs: null },
    ...{ skewAtRollMs: 0, writtenAtMs, bootAtMs: writtenAtMs - 3_600_000, shortLives: 0, cleanStop: false },
    ...o,
  };
  return JSON.stringify(data);
}

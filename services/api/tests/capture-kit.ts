/**
 * Purpose: the v5 devnet capture sets for the services' regression tests (QUESTION-FORMATS-SPEC 1.0.5 section 15;
 *          Sprint 49, lane qs: Sprint 48's carried item): the latest capture (tests/fixtures/campaigns-v5.json, each
 *          account a `campaigns-v5-<address>.bin`) and the one before it (`previous-campaigns-v5`), which lane qp keeps
 *          beside it since Sprint 48 (`238c76d3`; tests/brot/regression-v5-capture.ts, whose two rules this mirrors
 *          without its LiteSVM imports): an account the previous set shares byte for byte with the latest is kept once,
 *          under the latest's name, and every file read is held to its own set's recorded length and SHA-256, so a
 *          test never runs on bytes its record does not name. A previous set without the latest fails loudly.
 * Version: 0.1.0
 * Sprint:  49 (lane qs)
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";

const DIR = "tests/fixtures";
/** The capture sets, newest first, as scripts/capture-fixtures-campaigns-sets.ts writes them. */
export const CAPTURE_SETS = [
  { name: "latest", prefix: "campaigns-v5-", record: "campaigns-v5.json" },
  { name: "previous", prefix: "previous-campaigns-v5-", record: "previous-campaigns-v5.json" },
] as const;
const [LATEST] = CAPTURE_SETS;

type CaptureRecord = {
  slot: number;
  clock: { slot: string; unixTimestamp: string };
  campaigns: { address: string; kind: number }[];
  accounts: Record<string, { owner: string; length: number; sha256: string }>;
};
export type Capture = CaptureRecord & { name: string; bytesOf(address: string): Uint8Array<ArrayBuffer> };

function captureOf(set: (typeof CAPTURE_SETS)[number]): Capture {
  const record = JSON.parse(readFileSync(`${DIR}/${set.record}`, "utf8")) as CaptureRecord;
  const bytesOf = (address: string) => {
    const own = `${DIR}/${set.prefix}${address}.bin`;
    const data = new Uint8Array(readFileSync(existsSync(own) ? own : `${DIR}/${LATEST.prefix}${address}.bin`));
    const entry = record.accounts[address];
    const sha = createHash("sha256").update(data).digest("hex");
    if (!entry || entry.length !== data.length || entry.sha256 !== sha)
      throw new Error(`${set.name}: ${address} is not the file its record names`);
    return data;
  };
  return { ...record, name: set.name, bytesOf };
}

/** Every capture set on disk, newest first. */
export function captures(): Capture[] {
  const sets = CAPTURE_SETS.filter((s) => existsSync(`${DIR}/${s.record}`));
  if (sets.length > 0 && sets[0] !== LATEST) throw new Error("a previous capture set without the latest one");
  return sets.map(captureOf);
}

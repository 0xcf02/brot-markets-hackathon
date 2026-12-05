/**
 * Purpose: the one reader of tests/vectors/cake-question-keys.json in the SDK's tests (kind 19's question keys, written by
 *          the test kit and replayed by the program's cake_question_key.rs): each vector's name, time, content hash and
 *          key. The key's field name lives here alone, so renaming it in the file (CI's secret scan reads "key" as a
 *          credential's name, ORCH 2026-11-24) is a one-line change.
 * Version: 0.1.0
 * Sprint:  47 (lane qw)
 */
import { readFileSync } from "node:fs";

/** The vector file's field that holds each question's key. */
export const KEY_FIELD = "key";

export type CakeKeyVector = { name: string; now: bigint; contentHash: string; key: string };

export function cakeKeyVectors(path = "tests/vectors/cake-question-keys.json"): CakeKeyVector[] {
  const rows = JSON.parse(readFileSync(path, "utf8")) as Record<string, string>[];
  return rows.map((r) => ({ name: r.name!, now: BigInt(r.now!), contentHash: r.content_hash!, key: r[KEY_FIELD]! }));
}

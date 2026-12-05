/**
 * Purpose: one paid opening of kinds 11 to 14 fed to both sides from the same LiteSVM world: the SDK's `validateOpenCampaign` verdict from the
 *          world's accounts, then the program's from the same bytes, both expected to equal `expected`. Shared by `pools-open-parity.test.ts` and
 *          `dbc-within-parity.test.ts` (Sprint 54, fix round: moved out of the first so the second does not copy it).
 * Version: 0.1.0
 * Sprint:  54 (lane qw)
 */
import { expect } from "bun:test";
import type { Address } from "@solana/kit";

import { errorName } from "@brot/sdk/read";

import type { BrotErrorName } from "../brot/errors";
import { openArgs, otherKind } from "../brot/opening";
import { version } from "../brot/p1-support";
import * as P from "../brot/program";
import { DBC_CONFIG, METRIC, type PoolsWorld } from "../brot/questions-pools-kit";
import { openPool } from "../brot/questions-pools-open";
import { sdkVerdict } from "./open-parity";

const K = P.ReaderKind;

export type Ask = { kind: number; target: bigint; deadlineAt: bigint; metric?: Address; config?: Address | false };

/** The window's end of kind 14 for `window` seconds, the deadline Sprint 54's rule asks. */
export const endOf = (w: PoolsWorld, window: bigint) => w.launch + window;
const verdictName = (v: Awaited<ReturnType<typeof sdkVerdict>>) => (v.ok ? "accepted" : v.refusal.errorName);

/** One paid opening on both sides: the SDK's verdict from the world's accounts, then the program's from the same bytes. */
export async function both(w: PoolsWorld, expected: BrotErrorName | "accepted", a: Ask) {
  const metric = a.metric ?? METRIC[a.kind]!;
  const config = a.kind === K.DbcGraduatedWithin && a.config !== false ? (a.config ?? DBC_CONFIG) : undefined;
  const over = {
    ...otherKind(a.kind, a.target, { deadlineAt: a.deadlineAt }),
    expectedParamsVersion: await version(w),
  };
  const sdk = await sdkVerdict(w, w.creator, openArgs(w, over), { metric, curveConfig: config });
  const { sent } = await openPool(w, { ...a, path: "paid" });
  const program = sent.ok ? "accepted" : (errorName(sent.code ?? -1) ?? `code ${sent.code}`);
  expect({ program, sdk: verdictName(sdk) }).toEqual({ program: expected, sdk: expected });
}

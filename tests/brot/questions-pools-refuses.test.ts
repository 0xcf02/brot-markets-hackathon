/**
 * Purpose: what an opening of kinds 11 to 14 refuses on the binary in LiteSVM (QUESTION-FORMATS-SPEC sections 3.2, 5.3, 6.1 and
 *          12; Sprint 53): a wallet without the public bits (`SourceNotPublic`), a source whose floor is zero
 *          (`SubjectBelowFloor`), the formats section unset, kind 12 on every path (`ReaderKindNotOpen`: not listed, no real byte)
 *          and kind 14's rows, its deadline being the window's end included. The readers' own rows are
 *          ./questions-pools-readers.test.ts's; the openings that succeed and settle, ./questions-pools.test.ts's. Needs the SBF
 *          build (the devnet one). Filter: `bun test tests/ -t "what an opening refuses"`.
 * Version: 0.2.0 (Sprint 53's fix round: kind 12's refusal, kind 14's deadline; the readers' rows moved out)
 * Sprint:  53 (kinds 11 to 14 and the house demonstrations)
 */
import { describe, expect, test } from "bun:test";

import * as P from "./program";
import {
  CLMM_POOL,
  OPEN_KINDS,
  poolsWorld,
  REAL,
  setPools,
  windowDeadline,
  type PoolsWorld,
} from "./questions-pools-kit";
import { openPool } from "./questions-pools-open";
import { setFixture } from "./readers";
import { expectError, expectOk, now } from "./setup";

const WEEK = 7n * P.DAY;
const K = P.ReaderKind;
const GAP = 10_000_000_000n;
const WINDOW = 3n * P.DAY;
const TARGETS: Record<number, bigint> = {
  [K.DammV2FeesAtLeast]: REAL.dammProtocolA + 17n * P.SOL,
  [K.AmmLockedLpAtLeast]: 1_500_000n,
  [K.ClmmFeesAtLeast]: REAL.clmmFees0 + 30n * GAP,
  [K.DbcGraduatedWithin]: WINDOW,
};

describe("kinds 11 to 14: what an opening refuses", () => {
  const ask = (w: PoolsWorld, kind: number, over: Record<string, unknown> = {}) => ({
    kind,
    target: TARGETS[kind]!,
    deadlineAt: kind === K.DbcGraduatedWithin ? windowDeadline(w, WINDOW) : now(w.client) + WEEK,
    ...over,
  });

  test("a wallet needs the kind's and the source's public bits; the house does not", async () => {
    for (const kind of OPEN_KINDS) {
      const closed = await poolsWorld({ public: false });
      expectError((await openPool(closed, { ...ask(closed, kind), path: "paid" })).sent, "SourceNotPublic");
      expectOk((await openPool(closed, { ...ask(closed, kind), path: "house" })).sent);
      const open = await poolsWorld();
      expectOk((await openPool(open, { ...ask(open, kind), path: "paid" })).sent);
    }
  });

  test("a source whose floor is zero refuses the opening, the house's too (SubjectBelowFloor); an unset section refuses all", async () => {
    const floors = (source: number) => Array.from({ length: 14 }, (_, i) => (i === source ? 0 : 50_000));
    for (const [kind, source] of [
      [K.DammV2FeesAtLeast, 6],
      [K.ClmmFeesAtLeast, 8],
      [K.DbcGraduatedWithin, 5],
    ] as const) {
      const w = await poolsWorld({ floors: floors(source) });
      for (const path of ["house", "paid"] as const)
        expectError((await openPool(w, { ...ask(w, kind), path })).sent, "SubjectBelowFloor");
    }
    const unset = await poolsWorld({ formats: false });
    expectError((await openPool(unset, ask(unset, K.DammV2FeesAtLeast))).sent, "FormatsSectionUnset");
  });

  test("kind 12 opens nowhere: with its bits, its section, its floor and its public bits all set, the house's and a wallet's opening are ReaderKindNotOpen", async () => {
    // The reader is built and tested on SYNTHETIC bytes (offset 395 is on no real byte), so the program does not list it.
    const w = await poolsWorld();
    for (const path of ["house", "paid"] as const)
      expectError((await openPool(w, { ...ask(w, K.AmmLockedLpAtLeast), path })).sent, "ReaderKindNotOpen");
    // A zero floor does not change it: the kind never reaches the section's rows.
    const zero = await poolsWorld({ floors: Array.from({ length: 14 }, (_, i) => (i === 7 ? 0 : 50_000)) });
    expectError((await openPool(zero, ask(zero, K.AmmLockedLpAtLeast))).sent, "ReaderKindNotOpen");
  });

  test("kind 14's rows: the config, a launch by slot, the window's bounds and end, a curve already graduated, a window already over", async () => {
    const w = await poolsWorld();
    const ok = ask(w, K.DbcGraduatedWithin);
    const noConfig = (await openPool(w, { ...ok, config: false })).sent;
    expect(!noConfig.ok && noConfig.error.includes("NotEnoughAccountKeys")).toBe(true);
    expectError((await openPool(w, { ...ok, config: CLMM_POOL })).sent, "CurveConfigMismatch");
    expectError((await openPool(w, { ...ok, target: 59n })).sent, "WindowOutOfRange");
    expectError((await openPool(w, { ...ok, target: 31_536_001n })).sent, "WindowOutOfRange");
    setPools(w, { dbc: { launch: w.launch - 4n * P.DAY } });
    expectError((await openPool(w, ok)).sent, "AnswerImpossibleAtBirth");
    setPools(w, { dbc: { launch: w.launch, graduatedAt: w.launch + 5n } });
    expectError((await openPool(w, ok)).sent, "TargetAlreadyTouched");
    setPools(w, { dbc: { launch: 400_000_000n } });
    expectError((await openPool(w, ok)).sent, "ReaderBadLayout");
    // 10% of the 85 SOL threshold must still be missing: 76.5 SOL raised opens, one lamport more is too close.
    setPools(w, { dbc: { launch: w.launch, raised: 76_500_000_001n } });
    expectError((await openPool(w, ok)).sent, "TargetTooClose");
    setPools(w, { dbc: { launch: w.launch, raised: 76_500_000_000n } });
    expectOk((await openPool(w, ok)).sent);
    setPools(w, {});
    setFixture(w.client, "dbc-config-85sol", { mutate: (data) => (data[234] = 0) });
    expectError((await openPool(w, ok)).sent, "CurveStartsBySlot");
  });

  test("kind 14's deadline is the window's end to the second: a week later, a second later or a second before it is WindowOutOfRange", async () => {
    const w = await poolsWorld();
    const end = w.launch + WINDOW;
    const at = (deadlineAt: bigint) => openPool(w, { ...ask(w, K.DbcGraduatedWithin), deadlineAt });
    // The first rule took any deadline after the end (red team M2): a week out left the money parked 601,801 s after the window;
    // the second (a grid step of tolerance) left a NO takeable at `end - 1` (red team M-1).
    for (const deadlineAt of [now(w.client) + WEEK, end + 300n, end + 299n, end + 1n, end - 1n])
      expectError((await at(deadlineAt)).sent, "WindowOutOfRange");
    expectOk((await at(end)).sent);
  });

  test("kind 14 opened 601 to 898 s before the window's end cannot open at all: the end is a campaign under 900 s (DurationTooShort), and no later deadline takes its place", async () => {
    // Red team M-1's exact case: the tolerance let such a campaign open with a deadline past `end` and entries closing after the
    // window, so a NO was taken at the window's last second (proven on the binary at 601, 700, 897 and 898 s).
    for (const ahead of [601n, 700n, 897n, 898n]) {
      const w = await poolsWorld();
      const window = now(w.client) - w.launch + ahead;
      const end = w.launch + window;
      const at = (deadlineAt: bigint) => openPool(w, { ...ask(w, K.DbcGraduatedWithin), target: window, deadlineAt });
      expectError((await at(end)).sent, "DurationTooShort");
      // Any later deadline is refused too: the schedule's 900 s first where the campaign is still shorter, the window's rule after.
      for (const deadlineAt of [end + 1n, end + 74n, end + 299n])
        expectError(
          (await at(deadlineAt)).sent,
          deadlineAt - now(w.client) < 900n ? "DurationTooShort" : "WindowOutOfRange",
        );
    }
    // 900 s ahead is the shortest campaign: it opens, with its deadline the end.
    const w = await poolsWorld();
    const window = now(w.client) - w.launch + 900n;
    expectOk(
      (await openPool(w, { ...ask(w, K.DbcGraduatedWithin), target: window, deadlineAt: w.launch + window })).sent,
    );
  });
});

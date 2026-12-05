/**
 * Purpose: the SDK's readers, rows, locks and recheck of kinds 11 (`DammV2FeesAtLeast`), 13 (`ClmmFeesAtLeast`) and 14
 *          (`DbcGraduatedWithin`) on the REAL captured pool bytes, with no binary (the parity with the program is
 *          tests/sdk/pools-open-parity.test.ts and pools-join-parity.test.ts): each reader's value, the owner, size and
 *          discriminator before any byte, the wrapped-SOL side, kind 11's fee mode at birth and not at the join, kind 14's launch,
 *          window and stamp; the opening rows a paid opening cannot reach (`AnswerImpossibleAtBirth` for a window already over:
 *          its deadline would be in the past). ./pools-contract.test.ts holds the offsets and the operators' keys.
 *          Filter: `bun test tests/ -t "kinds 11, 13 and 14 in the readers"`.
 * Version: 0.1.0
 * Sprint:  54 (lane qw)
 */
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";

import { fixtureBytes, FIXTURES } from "../brot/readers";

const K = R.ReaderKind;
const DAMM_OWNER = FIXTURES["damm-sol-usdc"]!.owner;
const DEVNET_RAYDIUM = R.RAYDIUM_CLMM_DEVNET_PROGRAM_ID;
/** A deadline well after the captured pool activated (a Unix second in 2027). */
const DEADLINE = 1_800_000_000n;
const damm = () => fixtureBytes("damm-sol-usdc").slice();
const clmm = () => fixtureBytes("pool-clmm-sol-usdc").slice();
const refusal = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    return R.isRefusal(error) ? error.errorName : `threw ${String(error)}`;
  }
  return "accepted";
};
const set64 = (data: Uint8Array, at: number, value: bigint) => new DataView(data.buffer).setBigUint64(at, value, true);

describe("kinds 11, 13 and 14 in the readers", () => {
  test("kind 11: the protocol fees on the wrapped-SOL side, the owner, size and discriminator before a byte", () => {
    expect(R.dammSolProtocolFees(DAMM_OWNER, damm())).toBe(461_079_529_385n);
    const swapped = damm();
    swapped.set(swapped.slice(168, 200), 200);
    swapped.set(new Uint8Array(32).fill(7), 168);
    set64(swapped, 608, 99n);
    expect(R.dammSolProtocolFees(DAMM_OWNER, swapped)).toBe(99n);
    expect(refusal(() => R.dammSolProtocolFees(DEVNET_RAYDIUM, damm()))).toBe("ReaderWrongOwner");
    expect(refusal(() => R.dammSolProtocolFees(DAMM_OWNER, damm().slice(1)))).toBe("ReaderBadLayout");
    const wrongType = damm();
    wrongType[0] ^= 1;
    expect(refusal(() => R.dammSolProtocolFees(DAMM_OWNER, wrongType))).toBe("ReaderBadLayout");
    const noSol = damm();
    noSol.fill(7, 168, 232);
    expect(refusal(() => R.dammSolProtocolFees(DAMM_OWNER, noSol))).toBe("PoolHasNoSolSide");
  });

  test("kind 11's mode: a pool whose SOL is token A under a mode other than 0 is a NO at birth, and still reads at a join", () => {
    for (const mode of [1, 2, 255]) {
      const pool = damm();
      pool[484] = mode;
      expect(refusal(() => R.dammSolProtocolFeesAtBirth(DAMM_OWNER, pool, DEADLINE))).toBe("AnswerImpossibleAtBirth");
      expect(R.dammSolProtocolFees(DAMM_OWNER, pool)).toBe(461_079_529_385n);
    }
    expect(R.dammSolProtocolFeesAtBirth(DAMM_OWNER, damm(), DEADLINE)).toBe(461_079_529_385n);
    // SOL as token B books its fee there under any mode.
    const solB = damm();
    solB.set(solB.slice(168, 200), 200);
    solB.set(new Uint8Array(32).fill(7), 168);
    for (const mode of [0, 1, 2]) {
      solB[484] = mode;
      expect(R.dammSolProtocolFeesAtBirth(DAMM_OWNER, solB, DEADLINE)).toBe(R.dammSolProtocolFees(DAMM_OWNER, solB));
    }
    // Sprint 54: a mode past the program's three (BothToken, OnlyB, Compounding) is a bad layout for SOL as token B at birth only.
    solB[484] = 3;
    expect(refusal(() => R.dammSolProtocolFeesAtBirth(DAMM_OWNER, solB, DEADLINE))).toBe("ReaderBadLayout");
    expect(R.dammSolProtocolFees(DAMM_OWNER, solB)).toBe(67_706_590_564n);
  });

  test("kind 11's live pool, at birth only: disabled, no protocol share, activating by time after the deadline are NO from the start", () => {
    const live = (edit: (pool: Uint8Array) => void) => {
      const pool = damm();
      edit(pool);
      return refusal(() => R.dammSolProtocolFeesAtBirth(DAMM_OWNER, pool, DEADLINE));
    };
    expect(live(() => {})).toBe("accepted");
    expect(live((p) => (p[481] = 1))).toBe("AnswerImpossibleAtBirth");
    expect(live((p) => (p[48] = 0))).toBe("AnswerImpossibleAtBirth");
    // Activation: by time after the deadline refuses, at it or before passes; by slot is never compared.
    expect(
      live((p) => {
        p[480] = 1;
        set64(p, 472, DEADLINE + 1n);
      }),
    ).toBe("AnswerImpossibleAtBirth");
    expect(
      live((p) => {
        p[480] = 1;
        set64(p, 472, DEADLINE);
      }),
    ).toBe("accepted");
    expect(
      live((p) => {
        p[480] = 0;
        set64(p, 472, DEADLINE + 1_000_000n);
      }),
    ).toBe("accepted");
    expect(
      live((p) => {
        p[480] = 1;
        set64(p, 472, (1n << 64n) - 1n);
      }),
    ).toBe("AnswerImpossibleAtBirth");
    // The order: the SOL side, the mode, then these rows.
    expect(
      live((p) => {
        p.fill(7, 168, 232);
        p[481] = 1;
      }),
    ).toBe("PoolHasNoSolSide");
    expect(
      live((p) => {
        p[484] = 1;
        p[481] = 1;
      }),
    ).toBe("AnswerImpossibleAtBirth");
    // A join or a resolution reads none of them.
    const off = damm();
    off[481] = 1;
    off[48] = 0;
    expect(R.dammSolProtocolFees(DAMM_OWNER, off)).toBe(461_079_529_385n);
  });

  test("kind 13: three programs (Raydium's devnet id, PancakeSwap's, Stabble's), the total on the wrapped-SOL side, the swap bit at birth only", () => {
    expect(R.clmmSolFees(DEVNET_RAYDIUM, clmm())).toBe(27_787_021_622_565n);
    for (const owner of [
      "HpNfyc2Saw7RKkQd8nEL4khUcuPhQ7WwY1B2qjx8jxFq",
      "6dMXqGZ3ga2dikrYS9ovDXgHGh5RUsb2RTUj6hrQXhk6",
    ])
      expect(R.clmmSolFees(owner, clmm())).toBe(27_787_021_622_565n);
    // Raydium's mainnet id and any other program are refused: the devnet build reads devnet pools.
    for (const owner of ["CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK", DAMM_OWNER])
      expect(refusal(() => R.clmmSolFees(owner, clmm()))).toBe("ReaderWrongOwner");
    // The swap bit (bit 4 of the status byte at 389): a disabled swap is a NO at birth, after the SOL side; the join still reads it.
    const swapOff = clmm();
    swapOff[389] = 1 << 4;
    expect(refusal(() => R.clmmSolFeesAtBirth(DEVNET_RAYDIUM, swapOff, 1n << 62n))).toBe("AnswerImpossibleAtBirth");
    expect(R.clmmSolFees(DEVNET_RAYDIUM, swapOff)).toBe(27_787_021_622_565n);
    swapOff[389] = 0b1110_1111;
    expect(R.clmmSolFeesAtBirth(DEVNET_RAYDIUM, swapOff, 1n << 62n)).toBe(27_787_021_622_565n);
    swapOff.fill(7, 73, 137);
    swapOff[389] = 1 << 4;
    expect(refusal(() => R.clmmSolFeesAtBirth(DEVNET_RAYDIUM, swapOff, 1n << 62n))).toBe("PoolHasNoSolSide");
    expect(refusal(() => R.clmmSolFees(DEVNET_RAYDIUM, clmm().slice(8)))).toBe("ReaderBadLayout");
    const second = clmm();
    second.set(second.slice(73, 105), 105);
    second.set(new Uint8Array(32).fill(7), 73);
    set64(second, 1_048, 5n);
    expect(R.clmmSolFees(DEVNET_RAYDIUM, second)).toBe(5n);
    second.fill(7, 73, 137);
    expect(refusal(() => R.clmmSolFees(DEVNET_RAYDIUM, second))).toBe("PoolHasNoSolSide");
  });

  /** Kind 14's context on the captured curve, launched `launchAgo` seconds before `now`. */
  const curve = (o: { window: bigint; deadline?: bigint; launchAgo?: bigint; raised?: bigint; byTime?: boolean }) => {
    const now = 1_790_000_000n;
    const pool = fixtureBytes("dbc-pool-stage0").slice();
    const launch = now - (o.launchAgo ?? 600n);
    set64(pool, 296, launch);
    if (o.raised !== undefined) set64(pool, 240, o.raised);
    const config = fixtureBytes("dbc-config-85sol").slice();
    config[234] = o.byTime === false ? 0 : 1;
    const ctx = {
      kind: K.DbcGraduatedWithin,
      metric: { address: FIXTURES["dbc-pool-stage0"]!.address, owner: R.DBC_PROGRAM_ID, data: pool },
      curveConfig: { address: FIXTURES["dbc-config-85sol"]!.address, owner: R.DBC_PROGRAM_ID, data: config },
      dbcMinGraduationLamports: R.DBC_MIN_GRADUATION_LAMPORTS.real,
      target: o.window,
      deadlineAt: o.deadline ?? launch + o.window,
      clock: { unixTimestamp: now, slot: 1n, epoch: 0n },
    } as unknown as Parameters<typeof R.validateDbcWithin>[0];
    return { ctx, launch, end: launch + o.window };
  };
  const rowOf = (c: ReturnType<typeof curve>) => refusal(() => R.validateDbcWithin(c.ctx));

  test("kind 14's opening rows in the program's order, the deadline the window's end and nothing else", () => {
    expect(rowOf(curve({ window: 3_600n }))).toBe("accepted");
    expect(rowOf(curve({ window: 3_600n, byTime: false }))).toBe("CurveStartsBySlot");
    expect(rowOf(curve({ window: 59n }))).toBe("WindowOutOfRange");
    expect(rowOf(curve({ window: 31_536_001n }))).toBe("WindowOutOfRange");
    // The deadline AT the end opens; one second either side is `WindowOutOfRange` (the end alone, Sprint 54's rule).
    const c = curve({ window: 3_600n });
    for (const delta of [-1n, 1n, 299n, 300n])
      expect(rowOf(curve({ window: 3_600n, deadline: c.end + delta }))).toBe("WindowOutOfRange");
    // The window already over (the end at or before now): `AnswerImpossibleAtBirth`, before the deadline's row.
    expect(rowOf(curve({ window: 3_600n, launchAgo: 3_600n }))).toBe("AnswerImpossibleAtBirth");
    expect(rowOf(curve({ window: 3_600n, launchAgo: 7_200n, deadline: 0n }))).toBe("AnswerImpossibleAtBirth");
    // The end one second ahead is open; the distance row is last (76.5 SOL raised of 85 is the first too close).
    expect(rowOf(curve({ window: 3_600n, launchAgo: 3_599n }))).toBe("accepted");
    expect(rowOf(curve({ window: 3_600n, raised: 76_500_000_001n }))).toBe("TargetTooClose");
    expect(rowOf(curve({ window: 3_600n, raised: 76_500_000_000n }))).toBe("accepted");
    // A slot where a clock time belongs is the reader's refusal, before the window's bounds.
    expect(rowOf(curve({ window: 59n, launchAgo: 1_790_000_000n - 400_000_000n }))).toBe("ReaderBadLayout");
  });

  test("kind 14's lock and recheck: the curve completed or the window over; a stamp in the window decides", () => {
    const { ctx, launch, end } = curve({ window: 3_600n });
    const campaign = { target: 3_600n } as R.Campaign;
    const metric = ctx.metric as R.FetchedAccount;
    const at = (unixTimestamp: bigint) => ({ unixTimestamp });
    expect([R.dbcWithinLocked(campaign, metric, at(end)), R.dbcWithinLocked(campaign, metric, at(end + 1n))]).toEqual([
      false,
      true,
    ]);
    expect(R.stampInWindow(0n, launch, end)).toBe(false);
    expect([launch - 1n, launch, end, end + 1n].map((s) => R.stampInWindow(s, launch, end))).toEqual([
      false,
      true,
      true,
      false,
    ]);
    const done = new Uint8Array(metric.data);
    done[308] = 1;
    set64(done, 344, launch + 10n);
    expect(R.dbcWithinLocked(campaign, { ...metric, data: done }, at(launch))).toBe(true);
    expect(R.windowEnd(launch, 60n)).toBe(launch + 60n);
    expect(refusal(() => R.windowEnd(R.I64_MAX, 60n))).toBe("MathOverflow");
  });

  test("the locks of kinds 11 and 13 read the value as resolution does", () => {
    const campaign = { target: 461_079_529_386n } as R.Campaign;
    const owned = (data: Uint8Array, owner = DAMM_OWNER) => ({ address: "x", owner, data }) as R.FetchedAccount;
    expect(R.dammFeesLocked(campaign, owned(damm()))).toBe(false);
    expect(R.dammFeesLocked({ target: 461_079_529_385n } as R.Campaign, owned(damm()))).toBe(true);
    expect(R.clmmFeesLocked({ target: 27_787_021_622_565n } as R.Campaign, owned(clmm(), DEVNET_RAYDIUM))).toBe(true);
    expect(refusal(() => R.clmmFeesLocked(campaign, owned(clmm())))).toBe("ReaderWrongOwner");
  });
});

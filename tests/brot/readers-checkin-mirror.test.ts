/**
 * Purpose: the check-in mirror kind (`CheckinMirror`) in the program, on the real devnet record of IslandDAO V5
 *          (tests/fixtures/checkin-mirror-record-devnet.bin) moved to the test's clock: switched off by default; a
 *          team key opens a house campaign on one day's end once the admin switches it on; refused on a stale copy,
 *          a deadline inside a day and a count already met; bakers join until the count reaches the target; and
 *          resolution waits, records YES at the target, NO once the mirror saw the day end, and voids a stopped copy.
 * Version: 0.0.1
 * Sprint:  the IslandDAO check-in mirror (2026-11-06). Needs the SBF build.
 */
import { describe, expect, test } from "bun:test";
import { type Address } from "@solana/kit";

import { DEFAULT_LIMITS, DEFAULT_SWITCHES } from "./config-defaults";
import { join, newId, readCampaign } from "./flows";
import * as I from "./instructions";
import * as I25 from "./instructions-25";
import { openingWorld, otherKind, type OpeningWorld } from "./opening";
import * as P from "./program";
import { setFixture } from "./readers";
import { expectError, expectOk, fundedWallet, now, send, setTime } from "./setup";

const KIND = P.ReaderKind.CheckinMirror;
const BIT = 1 << KIND;
/** Offsets in the record (after SPL Record's 33-byte header): the event start, the observation, day `d`'s count. */
const HEADER = 33;
const AT = { start: HEADER + 65, observed: HEADER + 96, count: (d: number) => HEADER + 112 + 34 * d } as const;
const DAY = 5;
const ENTRY = P.SOL / 10n;
type Copy = { count?: number; observed?: bigint };

/** The world with the kind switched on, for paid openings and the house's. */
async function mirrorWorld(): Promise<OpeningWorld & { deadlineAt: bigint }> {
  const w = await openingWorld();
  const switches = { ...DEFAULT_SWITCHES, kinds_enabled: DEFAULT_SWITCHES.kinds_enabled | BIT };
  expectOk(await send(w, [await I.setSwitchesIx(w.admin, switches)]));
  const limits = { ...DEFAULT_LIMITS, house_kinds: DEFAULT_LIMITS.house_kinds | BIT };
  expectOk(await send(w, [await I.setLimitsIx(w.admin, limits)]));
  return { ...w, deadlineAt: now(w.client) + 7n * P.DAY };
}

/** The captured record, its event moved so that day 5 ends at the world's deadline, with `copy` written over it. */
function writeRecord(w: OpeningWorld & { deadlineAt: bigint }, copy: Copy = {}): Address {
  const mutate = (_: Uint8Array, view: DataView) => {
    view.setBigUint64(AT.start, w.deadlineAt - BigInt(DAY + 1) * P.DAY, true);
    view.setBigInt64(AT.observed, copy.observed ?? now(w.client) - 60n, true);
    view.setUint16(AT.count(DAY), copy.count ?? 40, true);
  };
  return setFixture(w.client, "checkin-mirror-record-devnet", { mutate }).address;
}

async function openOn(w: OpeningWorld & { deadlineAt: bigint }, target: bigint, deadlineAt = w.deadlineAt) {
  const args = { id: newId(), feedId: new Uint8Array(32), deadlineAt, maxLamports: 0n, ...otherKind(KIND, target) };
  const sent = await send(w, [await I25.houseOpenIx(w.team, args as I.OpenArgs, { metric: writeRecord(w) })]);
  return { sent, campaign: await P.campaignPda(args.id) };
}

const resolve = (w: OpeningWorld, campaign: Address, record: Address) =>
  send(w, [I.resolveCampaignIx(campaign, record)]);

describe("the check-in mirror kind on the captured devnet record", () => {
  test("switched off by default: ReaderKindNotOpen", async () => {
    const w = await openingWorld();
    const deadlineAt = now(w.client) + 7n * P.DAY;
    const args = { id: newId(), feedId: new Uint8Array(32), deadlineAt, maxLamports: 0n, ...otherKind(KIND, 55n) };
    const record = setFixture(w.client, "checkin-mirror-record-devnet").address;
    expectError(
      await send(w, [await I25.houseOpenIx(w.team, args as I.OpenArgs, { metric: record })]),
      "ReaderKindNotOpen",
    );
  });

  test("once switched on, a team key opens on a day's end; a stale copy, a mid-day deadline and a met count refuse", async () => {
    const w = await mirrorWorld();
    const { sent, campaign } = await openOn(w, 55n);
    expectOk(sent);
    expect(readCampaign(w, campaign)).toMatchObject({ kind: KIND, target: 55n, status: P.Status.Open });
    expectError((await openOn(w, 56n, w.deadlineAt - 3_600n)).sent, "DeadlineNotDayEnd");
    expectError((await openOn(w, 40n)).sent, "TargetAlreadyTouched");
    writeRecord(w, { observed: now(w.client) - 901n });
    const stale = { id: newId(), feedId: new Uint8Array(32), deadlineAt: w.deadlineAt, maxLamports: 0n };
    const args = { ...stale, ...otherKind(KIND, 57n) } as I.OpenArgs;
    const metric = writeRecord(w, { observed: now(w.client) - 901n });
    expectError(await send(w, [await I25.houseOpenIx(w.team, args, { metric })]), "MirrorStale");
  });

  test("bakers join until the count reaches the target; resolution then records YES", async () => {
    const w = await mirrorWorld();
    const { campaign } = await openOn(w, 55n);
    const record = writeRecord(w);
    const [yes, no] = [await fundedWallet(w), await fundedWallet(w)];
    expectOk(await join(w, yes, campaign, { side: P.Side.Yes, amount: ENTRY }));
    expectOk(await join(w, no, campaign, { side: P.Side.No, amount: ENTRY }));
    expectError(await resolve(w, campaign, record), "NotResolvableYet");
    writeRecord(w, { count: 55 });
    expectError(
      await join(w, no, campaign, { side: P.Side.No, amount: ENTRY, expectedEntryTotal: ENTRY }),
      "OutcomeKnowable",
    );
    expectOk(await resolve(w, campaign, record));
    expect(readCampaign(w, campaign)).toMatchObject({ outcome: P.Outcome.Yes, observed_value: 55n });
  });

  test("after the day: NO once the mirror saw its end, not yet before, void when the copy stopped", async () => {
    const w = await mirrorWorld();
    const one = await openOn(w, 55n);
    const two = await openOn(w, 60n);
    setTime(w.client, w.deadlineAt + 60n);
    const behind = writeRecord(w, { count: 54, observed: w.deadlineAt - 1n });
    expectError(await resolve(w, one.campaign, behind), "NotResolvableYet");
    const seen = writeRecord(w, { count: 54, observed: w.deadlineAt + 30n });
    expectOk(await resolve(w, one.campaign, seen));
    expect(readCampaign(w, one.campaign)).toMatchObject({ outcome: P.Outcome.No, observed_value: 54n });
    const stopped = writeRecord(w, { count: 54, observed: w.deadlineAt - 1n });
    setTime(w.client, w.deadlineAt + 21_601n);
    expectOk(await resolve(w, two.campaign, stopped));
    expect(readCampaign(w, two.campaign)).toMatchObject({
      outcome: P.Outcome.Void,
      void_reason: P.VoidReason.StaleFeed,
    });
  });
});

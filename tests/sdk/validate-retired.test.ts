/**
 * Purpose: the SDK's validation mirrors since Sprint 44 (QUESTION-FORMATS-SPEC 1.0.2 sections 7.10 and 12; the red
 *          team's L-7 and the diff audit's I-4 on lane qp): kind 6, retired, and kind 16, closed [FD 2026-12-01], refused at
 *          their reader's step (`ReaderKindNotOpen`) by `validateOpenCampaign` exactly as the program refuses them, switched
 *          off and with their bits on, and every other kind of 11 to 18 refused while its switch is off; row 1 by the cluster's
 *          list (a mainnet client names kind 9 unknown); the join lock refusing kinds 6 and 16 as the program's does, and kinds 11
 *          to 15, 17 and 18 by their reader's owner check (they read their lock); and no opening input for kind 6.
 *          The parity cases need the SBF build. Kinds 9, 10 and 19 read their lock (kind 19's: ./cake-read.test.ts and
 *          ./cake-parity.test.ts).
 * Version: 0.3.2 (Sprint 54's fix round: the title and header say what the lists hold: kind 16 alone has no lock); 0.3.1 (Sprint 47's fix round: 19 out of the unread kinds); 0.3.0 (Sprint 46, lane qw: kinds 9 and 10
 *          back in the parity with their bits on, refused for the unset formats section by both, ./questions-open-parity.test.ts for the rest; 0.2.1, lane qp's shared commit: with
 *          their bits on, only the kinds still without a reader; 0.2.0, the fix round: a kind 6 campaign decodes)
 * Sprint:  44 (lane qw); 46; 47
 */
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";
import { OpenCampaignInput } from "@brot/sdk/schemas";

import { DEFAULT_SWITCHES } from "../brot/config-defaults";
import { CAMPAIGN_OPENED } from "../brot/events-v5";
import { sampleBytes } from "../brot/idl";
import { offsetOf } from "../brot/layouts";
import * as I from "../brot/instructions";
import { openArgs, openingWorld, otherKind } from "../brot/opening";
import * as P from "../brot/program";
import { setFixture } from "../brot/readers";
import * as S from "../brot/structs";
import { expectOk, send } from "../brot/setup";
import { expectParity, sdkVerdict } from "./open-parity";

const RETIRED = R.ReaderKind.CheckinMirror;
const EXPANSION = [9, 10, 13, 16, 18, 19];
/** Sprint 46: kinds 9 and 10 have their readers on the devnet build, mirrored by the SDK (./kinds-questions.ts). */
// Sprint 47: kind 19 has its reader too, mirrored by the SDK since lane qw's pass (./cake-open-parity.test.ts).
// Sprint 53: kinds 11 to 14 have their readers in the program (their SDK mirrors are lane qw's: until then the join lock below
// refuses them, and `validateOpenCampaign` stops at the gate and then at the reader's step).
// Sprint 54: kind 16 (Kamino reserve fees) is built but kept out of `has_reader`, so it stands for "no reader"; 18 has its reader.
const NO_READER = [16];
// The join lock of kind 16 is `not_built` (kind 6 is retired); every other kind of 11 to 18 reads its account first (the owner).
const NO_LOCK = [16];
const POOL_LOCK = [11, 12, 13, 14, 15, 17, 18];
const READ = [9, 10, 13, 18, 19];
const bitsOf = (kinds: number[]) => kinds.reduce((mask, kind) => mask | (1 << kind), 0);

describe("the retired kind and the devnet build's new kinds in the validation mirrors", () => {
  test("switched off, as by default: ReaderKindNotOpen, the same as the program", async () => {
    const w = await openingWorld();
    const record = setFixture(w.client, "checkin-mirror-record-devnet").address;
    for (const kind of [RETIRED, ...EXPANSION])
      await expectParity(w, w.creator, "ReaderKindNotOpen", otherKind(kind, 55n), { metric: record });
  });

  test("their bits on in kinds_enabled: still refused, at the reader's step, the same as the program", async () => {
    const w = await openingWorld();
    const switches = {
      ...DEFAULT_SWITCHES,
      kinds_enabled: DEFAULT_SWITCHES.kinds_enabled | bitsOf([RETIRED, ...NO_READER, ...READ]),
    };
    expectOk(await send(w, [await I.setSwitchesIx(w.admin, switches)]));
    const record = setFixture(w.client, "checkin-mirror-record-devnet").address;
    for (const kind of [RETIRED, ...NO_READER])
      await expectParity(w, w.creator, "ReaderKindNotOpen", otherKind(kind, 55n), { metric: record });
    // Kinds 9, 10 and 19 reach their gate: the formats section is unset in this world, so each refuses it (fail closed).
    for (const kind of READ)
      await expectParity(w, w.creator, "FormatsSectionUnset", otherKind(kind, 55n, { epoch: kind === 10 ? 9n : 0n }), {
        metric: record,
      });
    // A byte past the devnet build's twenty kinds is unknown at row 1.
    await expectParity(w, w.creator, "UnknownReaderKind", otherKind(20, 55n), { metric: record });
  });

  test("row 1 by the cluster: a mainnet client names kinds 9 to 19 unknown, a devnet one does not", async () => {
    const w = await openingWorld();
    const record = setFixture(w.client, "checkin-mirror-record-devnet").address;
    const args = openArgs(w, otherKind(9, 55n));
    const on = (feeds: R.FeedCluster) => sdkVerdict(w, w.creator, args, { metric: record }, { feeds });
    const name = (check: R.OpenCampaignCheck) => (check.ok ? "accepted" : check.refusal.errorName);
    expect([name(await on("mainnet")), name(await on("devnet"))]).toEqual(["UnknownReaderKind", "ReaderKindNotOpen"]);
    expect(() => R.openingKind(6, "mainnet")).not.toThrow();
    expect(() => R.openingKind(19, "mainnet")).toThrow(R.BrotRefusal);
  });

  test("the join lock refuses kinds 6 and 16 as the program's join does, and kinds 11 to 15, 17 and 18 by their reader's owner check; kinds 9, 10 and 19 read their lock", () => {
    const metric = { address: P.SOL_USD_ACCOUNT, owner: R.SYSTEM_PROGRAM_ID, data: new Uint8Array() };
    const chain = { unixTimestamp: 1n, slot: 1n, epoch: 1n };
    for (const kind of [RETIRED, ...NO_LOCK]) {
      const campaign = { kind } as R.Campaign;
      expect(() => R.outcomeKnowable(campaign, metric, chain)).toThrow("ReaderKindNotOpen");
    }
    // Kinds 11, 13 and 14 check the metric account's owner before a byte (the program's join, `readers/*_fees.rs`, `dbc_within.rs`).
    for (const kind of POOL_LOCK)
      expect(() => R.outcomeKnowable({ kind } as R.Campaign, metric, chain)).toThrow("ReaderWrongOwner");
    // Sprint 46: a Clock campaign whose metric account is no Clock sysvar is bad data (`stored_target`); a stake share
    // locks at its epoch (./questions-join-parity.test.ts holds both to the program).
    const clock = { kind: 9, target: 5n, metricAccount: P.SOL_USD_ACCOUNT, deadlineAt: 9n } as R.Campaign;
    expect(() => R.outcomeKnowable(clock, metric, chain)).toThrow("BadAccountData");
    expect(R.outcomeKnowable({ kind: 10, epoch: 2n } as R.Campaign, metric, chain)).toBe(false);
    expect(R.outcomeKnowable({ kind: 10, epoch: 1n } as R.Campaign, metric, chain)).toBe(true);
  });

  test("no opening input names kind 6 any more; its campaigns still decode by their kind byte", () => {
    const input = {
      id: "1",
      params: { kind: "CheckinMirror", record: P.SOL_USD_ACCOUNT, target: "50", deadlineAt: "1800000000" },
      tier: "Loaf",
      maxLamports: "1",
    };
    expect(OpenCampaignInput.safeParse(input).success).toBe(false);
    expect([R.ReaderKind[6], R.clusterKnowsKind("devnet", 6), R.clusterKnowsKind("mainnet", 6)]).toEqual([
      "CheckinMirror",
      true,
      true,
    ]);
    // A kind 6 campaign and its opening event, built from the layout (tests/brot/structs.ts, events-v5.ts).
    const campaign = sampleBytes("Campaign");
    campaign.set([R.ACCOUNT_TAG.campaign, R.LAYOUT_VERSION.campaign], 0);
    campaign[offsetOf(S.CAMPAIGN, "kind")] = RETIRED;
    expect(R.decodeCampaign({ owner: R.PROGRAM_ID, data: campaign }).kind).toBe(RETIRED);
    const opened = sampleBytes("CampaignOpened");
    opened[offsetOf(CAMPAIGN_OPENED, "kind")] = RETIRED;
    const event = R.decodeEventData(Uint8Array.of(R.EVENT_IX_TAG, 4, ...opened));
    expect([event?.name, (event?.data as { kind: number }).kind]).toEqual(["CampaignOpened", RETIRED]);
  });
});

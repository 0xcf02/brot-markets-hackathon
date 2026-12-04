/**
 * Purpose: the six v2 section setters through the program in LiteSVM (Sprint 23): each, built by the SDK, stores its
 *          section and only that section and emits one ConfigChanged naming it; the tiers and the schedule raise
 *          `params_version`, the others leave it; each bounded section refuses a value past its bounds with its own
 *          error and writes nothing (a switch naming a seventh kind included); and the opening pays the Loaf tier as
 *          v1 paid `opening_fee_usd`.
 * Version: 0.0.2 (Sprint 23 review: the schedule's floors and the switches' kind bits)
 * Sprint:  23 (v5 foundations)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner } from "@solana/kit";

import { decodeGlobalConfig } from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import { expectRefused, expectSnapshot, TIER_OUT_OF_RANGE } from "./admin-helpers";
import {
  DEFAULT_LIMITS,
  DEFAULT_SCHEDULE,
  DEFAULT_SWITCHES,
  initConfig,
  loafOnly,
  openPriceCampaign,
  readCampaign,
  readConfig,
  sdkFornada,
  sdkValue,
  setLoaf,
  tier,
} from "./flows";
import * as I from "./instructions";
import * as P from "./program";
import { accountData, createWorld, expectError, expectOk, fundedWallet, send } from "./setup";

const configWorld = async () => {
  const w = await createWorld();
  const { admin } = await initConfig(w);
  return { w, admin };
};

describe("the v2 section setters", () => {
  test("each setter stores its section, emits ConfigChanged naming it, and moves the version for the tiers and the schedule only", async () => {
    const { w, admin } = await configWorld();
    const [a, b, c] = [await generateKeyPairSigner(), await generateKeyPairSigner(), await generateKeyPairSigner()];
    const v5Tiers = {
      count: 3,
      tiers: [tier(500n, 8_500, 100), tier(2_500n, 8_000, 120), tier(10_000n, 7_500, 150), tier(0n, 0, 0)],
    };
    const cases: [number, () => Promise<import("@solana/kit").Instruction>, string, unknown, number][] = [
      [
        P.ConfigChange.Tiers,
        () => T.buildSetTiers({ admin, tiers: sdkValue(v5Tiers) as T.TierTableArgs }),
        "tiers",
        v5Tiers,
        1,
      ],
      [
        P.ConfigChange.Schedule,
        () =>
          T.buildSetSchedule({
            admin,
            schedule: sdkValue({ ...DEFAULT_SCHEDULE, review_multiplier: 8 }) as T.ScheduleParamsArgs,
          }),
        "schedule",
        { ...DEFAULT_SCHEDULE, review_multiplier: 8 },
        2,
      ],
      [
        P.ConfigChange.Limits,
        () =>
          T.buildSetLimits({
            admin,
            limits: sdkValue({ ...DEFAULT_LIMITS, sponsor_max_usd: 10_000n }) as T.LimitParamsArgs,
            fornada: sdkFornada(),
          }),
        "limits",
        { ...DEFAULT_LIMITS, sponsor_max_usd: 10_000n },
        2,
      ],
      [
        P.ConfigChange.Roles,
        () =>
          T.buildSetRoles({
            cluster: "devnet",
            admin,
            roles: { creditsAuthority: a.address, houseOpener: b.address, voucherAuthority: c.address },
          }),
        "roles",
        { credits_authority: a.address, house_opener: b.address, voucher_authority: c.address },
        2,
      ],
      [
        P.ConfigChange.Switches,
        () => T.buildSetSwitches({ admin, switches: { kindsEnabled: 0b11_1111, featuresEnabled: 3 } }),
        "switches",
        { kinds_enabled: 0b11_1111, features_enabled: 3 },
        2,
      ],
      [
        P.ConfigChange.KindParams,
        () => T.buildSetKindParams({ admin, kindParams: { slots: [50_000n, 0n, 0n, 0n, 0n, 0n, 0n, 7n] } }),
        "kind_params",
        { slots: [50_000n, 0n, 0n, 0n, 0n, 0n, 0n, 7n] },
        2,
      ],
    ];
    for (const [change, build, section, value, version] of cases) {
      const before = await readConfig(w);
      const sent = expectOk(await send(w, [await build()]));
      await expectSnapshot(w, sent, change, admin.address);
      const after = await readConfig(w);
      expect(after[section]).toEqual(value);
      expect(after.params_version).toBe(version);
      // Nothing else moved.
      for (const key of Object.keys(before))
        if (key !== section && key !== "params_version") expect(after[key]).toEqual(before[key]);
    }
    // The SDK decodes the same config.
    const decoded = decodeGlobalConfig({ owner: P.PROGRAM_ID, data: accountData(w, await P.configPda()) });
    expect([decoded.tiers.count, decoded.switches.featuresEnabled, decoded.kindParams.slots[7]]).toEqual([3, 3, 7n]);
  });

  test("the bounded setters refuse a section past its bounds with its own error, and write nothing", async () => {
    const { w, admin } = await configWorld();
    for (const [label, change, error] of TIER_OUT_OF_RANGE) {
      const loaf = { ...tier(500n, 9_000, 100), ...change };
      await expectRefused(w, label, await I.setTiersIx(admin, loafOnly(loaf as ReturnType<typeof tier>)), error);
    }
    const noTier = { ...loafOnly(tier(500n, 9_000, 100)), count: 0 };
    await expectRefused(w, "no tier", await I.setTiersIx(admin, noTier), "TierUnknown");
    const fourth = { count: 4, tiers: [1, 2, 3, 4].map(() => tier(500n, 9_000, 100)) };
    await expectRefused(w, "a fourth tier", await I.setTiersIx(admin, fourth), "TierUnknown");
    const hidden = { count: 1, tiers: [tier(500n, 9_000, 100), tier(0n, 0, 1), tier(0n, 0, 0), tier(0n, 0, 0)] };
    await expectRefused(w, "a byte past the count", await I.setTiersIx(admin, hidden), "TierUnknown");
    const grid = { ...DEFAULT_SCHEDULE, question_deadline_grid_secs: 0 };
    await expectRefused(w, "a zero grid", await I.setScheduleIx(admin, grid), "ScheduleOutOfRange");
    const short = { ...DEFAULT_SCHEDULE, min_duration_secs: 899 };
    await expectRefused(
      w,
      "a shortest campaign under 15 min",
      await I.setScheduleIx(admin, short),
      "ScheduleOutOfRange",
    );
    const open = { ...DEFAULT_SCHEDULE, entry_close_bps: 0 };
    await expectRefused(w, "entries open to the deadline", await I.setScheduleIx(admin, open), "ScheduleOutOfRange");
    const order = { ...DEFAULT_SCHEDULE, review_min_secs: 43_201 };
    await expectRefused(
      w,
      "a review minimum above its maximum",
      await I.setScheduleIx(admin, order),
      "ScheduleOutOfRange",
    );
    const sponsors = { ...DEFAULT_LIMITS, max_sponsors: 11 };
    await expectRefused(w, "eleven sponsors", await I.setLimitsIx(admin, sponsors), "LimitOutOfRange");
    const turbo = { ...DEFAULT_LIMITS, turbo_fee_bps: 5_001 };
    await expectRefused(w, "a Turbo fee above 50%", await I.setLimitsIx(admin, turbo), "LimitOutOfRange");
    // Sprint 44: the devnet build knows kinds 0 to 19 (QUESTION-FORMATS-SPEC section 12), so bit 20 names none.
    const house = { ...DEFAULT_LIMITS, house_kinds: 1 << 20 };
    await expectRefused(w, "a twenty-first house kind", await I.setLimitsIx(admin, house), "LimitOutOfRange");
    const kinds = { ...DEFAULT_SWITCHES, kinds_enabled: 1 << 20 };
    await expectRefused(w, "a twenty-first kind switched on", await I.setSwitchesIx(admin, kinds), "LimitOutOfRange");
    // Sprint 43: the pool-price kind's slots, each past its bound (a US$999 floor, a 20 s gap cap).
    const shallow = { slots: [999n, 0n, 0n, 0n, 0n, 0n, 0n, 0n] };
    await expectRefused(w, "a pool floor under US$1,000", await I.setKindParamsIx(admin, shallow), "LimitOutOfRange");
    const gap = { slots: [0n, 0n, 0n, 0n, 20n, 0n, 0n, 0n] };
    await expectRefused(w, "a gap cap under 30 s", await I.setKindParamsIx(admin, gap), "LimitOutOfRange");
    // Sprint 23's scaffold: a feature bit section 6.1 does not name, and a credits ceiling above 1,000.
    const features = { ...DEFAULT_SWITCHES, features_enabled: 1 << 6 };
    await expectRefused(w, "an unnamed feature bit", await I.setSwitchesIx(admin, features), "LimitOutOfRange");
    const credits = { ...DEFAULT_LIMITS, credits_max: [15, 10, 1_001, 0] };
    await expectRefused(w, "1,001 Bakery credits", await I.setLimitsIx(admin, credits), "LimitOutOfRange");
    expect((await readConfig(w)).params_version).toBe(0);
  });

  test("an opening pays its tier's exact price, split and share, read at opening (V5-PROGRAM-SPEC section 5.1)", async () => {
    const { w, admin } = await configWorld();
    const creator = await fundedWallet(w);
    await setLoaf(w, admin, 600n, 9_500, 40);
    // A tier the table no longer offers is refused (the table holds the Loaf alone now).
    expectError(
      (await openPriceCampaign(w, creator, { tier: P.Tier.Batch, expectedParamsVersion: 1 })).sent,
      "TierUnknown",
    );
    const opened = await openPriceCampaign(w, creator, { tier: P.Tier.Loaf, expectedParamsVersion: 1 });
    expectOk(opened.sent);
    const c = readCampaign(w, opened.campaign);
    expect([c.opening_usd, c.creator_share_bps, c.origin]).toEqual([600n, 40, P.Origin.Paid]);
    expect(c.prize_lamports).toBe((c.opening_paid_lamports * 9_500n) / 10_000n);
  });
});

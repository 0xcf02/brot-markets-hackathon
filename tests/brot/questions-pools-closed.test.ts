/**
 * Purpose: kind 16 (`KaminoReserveFeesAtLeast`) is CLOSED on the binary (QUESTION-FORMATS-SPEC section 3.2: a field that can fall when
 *          anyone redeems the reserve's fees is a balance and is dropped): with EVERY gate on (the kind's bit, the house kinds, the
 *          formats section set, the kind 16 bit and the source 10 bit public) and the REAL mainnet reserve as the metric account,
 *          the house opening in SOL and in USDC, the paid opening and the credit opening all answer `ReaderKindNotOpen`, and no
 *          campaign account exists after any of them. The reader's files are compiled into the binary and nothing calls them; this
 *          test is what says so on the binary, which a reader's host tests cannot. Needs the SBF build (the devnet one).
 * Version: 0.1.0
 * Sprint:  54 (the fix round: the red team's proof R1)
 */
import { describe, expect, test } from "bun:test";

import { buildHouseOpenCampaign, buildOpenCampaign, buildOpenWithCredit } from "@brot/sdk/tx";

import { DEFAULT_LIMITS, DEFAULT_SWITCHES } from "./config-defaults";
import { newId } from "./flows";
import { defaultFormats } from "./formats-kit";
import * as I from "./instructions";
import { version } from "./p1-support";
import * as P from "./program";
import { questionMarkerOf } from "./question";
import { KINDS, poolsWorld, PUBLIC } from "./questions-pools-kit";
import { setFixture } from "./readers";
import { expectError, expectOk, now, send } from "./setup";
import { V1_ON } from "./usdc-support";

const KIND_16 = P.ReaderKind.KaminoReserveFeesAtLeast;
/** The bit of source 10 (`KaminoReserveFees`) in the formats section's `public_sources`. */
const SOURCE_10 = 1 << 10;

describe("kind 16 is closed on the binary", () => {
  test("with every gate on, on the real mainnet reserve, the house (SOL and USDC), the paid and the credit openings are all ReaderKindNotOpen and create nothing", async () => {
    const w = await poolsWorld();
    const bit = 1 << KIND_16;
    const kindBits = (KINDS as number[]).reduce((bits, kind) => bits | (1 << kind), 0) | bit;
    expectOk(
      await send(w, [
        await I.setSwitchesIx(w.admin, {
          kinds_enabled: DEFAULT_SWITCHES.kinds_enabled | kindBits,
          features_enabled: V1_ON,
        }),
      ]),
    );
    expectOk(
      await send(w, [
        await I.setLimitsIx(w.admin, { ...DEFAULT_LIMITS, house_kinds: DEFAULT_LIMITS.house_kinds | kindBits }),
      ]),
    );
    const section = {
      ...defaultFormats(),
      public_kinds: PUBLIC.public_kinds | bit,
      public_sources: PUBLIC.public_sources | SOURCE_10,
    };
    expectOk(await send(w, [await I.setFormatsIx(w.admin, section)]));

    // The real reserve's protocol-fee counter (`accumulated_protocol_fees_sf` at 344, a u128 with 60 fraction bits), a target above it.
    const reserve = setFixture(w.client, "house-kamino-reserve-mainnet");
    const view = new DataView(reserve.data.buffer);
    const counter = (view.getBigUint64(344, true) | (view.getBigUint64(352, true) << 64n)) >> 60n;
    expect(counter).toBeGreaterThan(0n);
    const target = counter + 17n * P.SOL;

    for (const [path, usdc] of [
      ["house", false],
      ["house", true],
      ["paid", false],
      ["credit", false],
    ] as const) {
      const id = newId();
      const currency = usdc ? 1 : 0;
      const args = {
        id,
        kind: KIND_16,
        direction: P.Direction.Above,
        feedId: new Uint8Array(32),
        target,
        deadlineAt: now(w.client) + 7n * P.DAY,
        epoch: 0n,
        expectedParamsVersion: await version(w),
        currency,
      };
      const token = usdc ? w.usdc : undefined;
      const metricAccount = reserve.address;
      const ix =
        path === "house"
          ? await buildHouseOpenCampaign({ opener: w.opener, args, metricAccount, usdc: token })
          : path === "paid"
            ? await buildOpenCampaign({
                creator: w.creator,
                args: { ...args, tier: P.Tier.Loaf, maxLamports: 10n * P.SOL },
                metricAccount,
                usdc: token,
              })
            : await buildOpenWithCredit({ creator: w.kol, args: { ...args, tier: P.Tier.Loaf }, metricAccount });
      const marker = await questionMarkerOf({
        kind: KIND_16,
        direction: P.Direction.Above,
        metric: metricAccount,
        target,
        deadlineAt: args.deadlineAt,
        epoch: 0n,
        currency,
      });
      // The question marker rides slot 4 of the house and paid openings and slot 5 of the credit one.
      expectError(await send(w, [I.withSlot(ix, path === "credit" ? 5 : 4, { address: marker })]), "ReaderKindNotOpen");
      expect(w.client.svm.getAccount(await P.campaignPda(id))?.exists ?? false).toBe(false);
    }
  }, 300_000);
});

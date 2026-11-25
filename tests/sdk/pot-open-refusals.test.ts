/**
 * Purpose: the opening's refusals `./pot-open-parity.test.ts` leaves out (coordinator L5; the fix round), each fed to
 *          `validatePotOpen` and to the binary from the same LiteSVM world: the three switches (CREDITS, HOUSE, USDC), the
 *          USDC mint unset, a credit past its expiry, the formats section unset, the Cake's two minimums, a gold feed
 *          opened on a Saturday, and the USDC refusals (the bound under the tier's units, a credit and a house opening
 *          accepted in USDC). Needs the SBF build. Filter: `bun test tests/ -t "a pot opening's other refusals"`.
 * Version: 0.1.0
 * Sprint:  49 (lane qw, the fix round)
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";

import * as R from "@brot/sdk/read";
import { Format, SubjectSource } from "@brot/sdk/read";

import { getGlobalConfigEncoder, getOpeningCreditsEncoder } from "../../packages/sdk/src/idl/generated/accounts";
import * as I from "../brot/instructions";
import * as P from "../brot/program";
import { later } from "../brot/questions-cake-flow";
import { potWorld } from "../brot/questions-pot-kit";
import { expectOk, send, setTime, type World } from "../brot/setup";
import { V1_ON, type UsdcWorld } from "../brot/usdc-support";
import { base, both, price, raw } from "./pot-open-both";

const rewrite = (w: World, at: Address, data: Uint8Array) => {
  const a = w.client.svm.getAccount(at);
  if (!a.exists) throw new Error("no account");
  w.client.svm.setAccount({
    address: at,
    data,
    executable: false,
    lamports: a.lamports,
    programAddress: P.PROGRAM_ID,
    space: BigInt(data.length),
  });
};
const config = async (w: World) => R.decodeGlobalConfig(raw(w, await P.configPda())!);
const features = async (w: UsdcWorld, off: number) => {
  const c = await config(w);
  expectOk(
    await send(w, [
      await I.setSwitchesIx(w.admin, { kinds_enabled: c.switches.kindsEnabled, features_enabled: V1_ON & ~off }),
    ]),
  );
};
const same = (name: R.BrotErrorName) => ({ sdk: name, program: name });
const accepted = { sdk: "accepted", program: "accepted" };

describe("a pot opening's other refusals", () => {
  test("the switches, the mint unset, an expired credit and the formats section unset", async () => {
    for (const [off, path, usdc] of [
      [R.FEATURES.credits, "credit", false],
      [R.FEATURES.house, "house", false],
      [R.FEATURES.usdc, "paid", true],
    ] as const) {
      const w = await potWorld();
      await features(w, off);
      expect(await both(w, base(w), path, usdc ? { currency: 1 } : {})).toEqual(same("FeatureDisabled"));
    }
    const unset = await potWorld();
    const c = await config(unset);
    const patched = getGlobalConfigEncoder().encode({ ...c, usdcMint: "11111111111111111111111111111111" as Address });
    rewrite(unset, await P.configPda(), Uint8Array.from(patched));
    expect(await both(unset, base(unset), "paid", { currency: 1 })).toEqual(same("UsdcNotSet"));
    const bare = await potWorld();
    const cfg = await config(bare);
    const section = Uint8Array.from(cfg.reserved);
    section[0] = 0;
    rewrite(bare, await P.configPda(), Uint8Array.from(getGlobalConfigEncoder().encode({ ...cfg, reserved: section })));
    expect(await both(bare, base(bare), "paid")).toEqual(same("FormatsSectionUnset"));
    const expired = await potWorld();
    const kol = expired.kol.address;
    const record = R.decodeOpeningCredits(raw(expired, await R.creditsAddress(kol))!);
    const past = Uint8Array.from(getOpeningCreditsEncoder().encode({ ...record, expiresAt: 1n }));
    rewrite(expired, await R.creditsAddress(kol), past);
    expect(await both(expired, base(expired), "credit")).toEqual(same("CreditsExpired"));
  });

  test("the Cake's window, a gold feed on a Saturday, and USDC: the bound, a credit and a house opening", async () => {
    const w = await potWorld();
    // 1,200 s out: long enough for the schedule, short of the formats section's minimum measured window.
    const t = w.client.svm.getClock().unixTimestamp;
    const short = base(w, { deadlineAt: t - (t % 300n) + 1_200n });
    expect(await both(w, short, "paid")).toEqual(same("WindowOutOfRange"));
    // A paid opening in USDC: the bound under the tier's units, then the paths a USDC pot takes (a credit and the house's).
    expect(await both(w, base(w), "paid", { currency: 1, maxLamports: 1n })).toEqual(same("OpeningAboveMaxLamports"));
    const credit = base(w, { deadlineAt: base(w).deadlineAt + 300n });
    expect(await both(w, credit, "credit", { currency: 1 })).toEqual(accepted);
    const house = base(w, { deadlineAt: base(w).deadlineAt + 600n });
    expect(await both(w, house, "house", { currency: 1 })).toEqual(accepted);
    // Gold (feed 17) is open on weekdays only: opened on a Saturday it is refused at birth, as the program refuses it.
    const gold = await potWorld();
    setTime(gold.client, 1_800_086_400n);
    later(gold, 0n);
    const onGold = base(gold, { subjects: [price(17), price(0), price(1)], deadlineAt: 1_800_086_400n + 7n * 86_400n });
    expect(onGold.format).toBe(Format.MultipleChoice);
    expect(onGold.subjects[0]!.source).toBe(SubjectSource.PythPrice);
    expect(await both(gold, onGold, "paid")).toEqual(same("MarketClosedAtBirth"));
  });
});

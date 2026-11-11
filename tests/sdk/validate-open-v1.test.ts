/**
 * Purpose: the SDK's mirror of a V1 opening's rules (`read/validate/open-v1.ts`, Sprint 37b's fix round, coordinator 6),
 *          each refusal with the program's own error and in the program's order (`v1_opening.rs::v1_rules`,
 *          `Currency::from_arg`, `usdc_payment.rs`): the currency byte, the CO_CREATOR switch, the split (named and
 *          unnamed), the co-creator's roles, its signature, the USDC switch and mint, and the unit charge's bound.
 *          Filter: `bun test tests/ -t "a V1 opening's rules"`.
 * Version: 0.0.1
 * Sprint:  37b (the fix round)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner } from "@solana/kit";

import {
  chargeUnits,
  Currency,
  decodeGlobalConfig,
  FEATURES,
  isRefusal,
  minEntryUnits,
  openingCurrency,
  SYSTEM_PROGRAM_ID,
  type GlobalConfig,
} from "@brot/sdk/read";
import { checkV1Opening } from "../../packages/sdk/src/read/validate/open-v1";

import { openingWorld } from "../brot/opening";
import * as P from "../brot/program";
import { accountData } from "../brot/setup";

const USD = 1_000_000n;
const MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

/** The error `run` refuses with, or "ok". */
function refusal(run: () => unknown): string {
  try {
    run();
    return "ok";
  } catch (error) {
    if (isRefusal(error)) return error.errorName;
    throw error;
  }
}

async function fixture() {
  const w = await openingWorld();
  const base = decodeGlobalConfig({ owner: P.PROGRAM_ID, data: accountData(w, await P.configPda()) });
  const config = (features: number, mint: string = MINT): GlobalConfig =>
    ({ ...base, usdcMint: mint, switches: { ...base.switches, featuresEnabled: features } }) as GlobalConfig;
  return { w, config };
}

const ON = 63 | FEATURES.usdc | FEATURES.coCreator;

describe("a V1 opening's rules", () => {
  test("the currency byte: 0 SOL, 1 USDC, any other CurrencyUnknown", () => {
    expect([openingCurrency(undefined), openingCurrency(0), openingCurrency(1)]).toEqual([
      Currency.Sol,
      Currency.Sol,
      Currency.Usdc,
    ]);
    expect(refusal(() => openingCurrency(2))).toBe("CurrencyUnknown");
    expect(refusal(() => openingCurrency(255))).toBe("CurrencyUnknown");
  });

  test("the co-creator: its switch, its split, its roles and its signature, in the program's order", async () => {
    const { w, config } = await fixture();
    const kol = (await generateKeyPairSigner()).address;
    const me = w.creator.address;
    const check = (cfg: GlobalConfig, args: object, signs = true) =>
      refusal(() => checkV1Opening(cfg, me, args, Currency.Sol, signs));
    expect(check(config(63), { coCreator: kol, coCreatorShareBps: 7_000 })).toBe("FeatureDisabled");
    // The switch comes before the split: an unnamed split above 0 is refused by the switch while it is off.
    expect(check(config(63), { coCreatorShareBps: 5 })).toBe("FeatureDisabled");
    expect(check(config(ON), { coCreatorShareBps: 5 })).toBe("CoCreatorSplitOutOfRange");
    expect(check(config(ON), { coCreator: kol, coCreatorShareBps: 10_001 })).toBe("CoCreatorSplitOutOfRange");
    expect(check(config(ON), { coCreator: kol, coCreatorShareBps: 0 })).toBe("ok");
    expect(check(config(ON), { coCreator: kol, coCreatorShareBps: 10_000 })).toBe("ok");
    expect(check(config(ON), { coCreator: me, coCreatorShareBps: 7_000 })).toBe("CoCreatorNotAllowed");
    expect(check(config(ON), { coCreator: w.team.address, coCreatorShareBps: 7_000 })).toBe("CoCreatorNotAllowed");
    expect(check(config(ON), { coCreator: config(ON).admin, coCreatorShareBps: 7_000 })).toBe("CoCreatorNotAllowed");
    expect(check(config(ON), { coCreator: kol, coCreatorShareBps: 7_000 }, false)).toBe("CoCreatorNotSigner");
    expect(check(config(ON), {})).toBe("ok");
  });

  test("USDC: its switch, then its mint; the tier's units at most the bound; the minimum entry in units", async () => {
    const { w, config } = await fixture();
    const usdc = (cfg: GlobalConfig) => refusal(() => checkV1Opening(cfg, w.creator.address, {}, Currency.Usdc));
    expect(usdc(config(63))).toBe("FeatureDisabled");
    expect(usdc(config(ON, SYSTEM_PROGRAM_ID))).toBe("UsdcNotSet");
    expect(usdc(config(ON))).toBe("ok");
    // A co-creator's refusal comes before the currency's, as `v1_rules` orders them.
    const both = refusal(() =>
      checkV1Opening(
        config(256),
        w.creator.address,
        { coCreator: w.creator.address, coCreatorShareBps: 1 },
        Currency.Usdc,
      ),
    );
    expect(both).toBe("FeatureDisabled");
    const terms = { usd: 500n, prizeBps: 8_500 };
    expect(chargeUnits(terms, 500n * USD)).toMatchObject({
      paid: 500n * USD,
      prize: 425n * USD,
      fee: 75n * USD,
      price: 0n,
    });
    expect(refusal(() => chargeUnits(terms, 500n * USD - 1n))).toBe("OpeningAboveMaxLamports");
    expect(minEntryUnits(1n)).toBe(USD);
  });
});

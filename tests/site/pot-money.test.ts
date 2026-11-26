/**
 * Purpose: the creation box's money (Sprint 51: "USDC in the creation box"): a pot opens in USDC only while the config's USDC
 *          switch is on (`openCurrency`: SOL whatever the draft holds while it is off), the box draws the choice only then
 *          (`PotMoney`), with the USDC feature's own words, and the draft names the same question in either money (the opening's
 *          USDC path itself is the SDK's, tested on the binary by tests/sdk/pot-open-parity). Needs the SBF build.
 *          Filter: `bun test tests/ -t "a pot's creation money"`.
 * Version: 0.1.0
 * Sprint:  51 (lane qw)
 */
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";

import { PotMoney } from "../../app/features/pot-open/pot-money";
import { askOf, FIRST_DRAFT, openCurrency, type PotDraft } from "../../app/features/pot-open/question";
import { usdcOn } from "../../app/features/usdc/switches";
import * as P from "../brot/program";
import { potWorld } from "../brot/questions-pot-kit";

async function configOf(features: number): Promise<R.GlobalConfig> {
  const w = await potWorld({ formats: 1 << R.Format.MultipleChoice });
  const a = w.client.svm.getAccount(await P.configPda());
  if (!a.exists) throw new Error("no config");
  const config = R.decodeGlobalConfig({ owner: a.programAddress, data: new Uint8Array(a.data) });
  return { ...config, switches: { ...config.switches, featuresEnabled: features } };
}
const usdc: PotDraft = { ...FIRST_DRAFT, currency: "usdc" };

describe("a pot's creation money", () => {
  test("USDC only while the switch is on; SOL whatever the draft holds otherwise", async () => {
    const off = await configOf(0);
    const on = await configOf(R.FEATURES.usdc);
    expect([usdcOn(off), usdcOn(on), usdcOn(null), usdcOn(undefined)]).toEqual([false, true, false, false]);
    expect(openCurrency(on, usdc)).toBe(R.Currency.Usdc);
    expect(openCurrency(on, FIRST_DRAFT)).toBe(R.Currency.Sol);
    for (const config of [off, null, undefined]) expect(openCurrency(config, usdc)).toBe(R.Currency.Sol);
    expect(FIRST_DRAFT.currency).toBe("sol");
  });

  test("the box draws the choice only while the switch is on, in the USDC feature's own words", async () => {
    const off = await configOf(0);
    const on = await configOf(R.FEATURES.usdc);
    const set = () => undefined;
    expect(PotMoney({ config: off, draft: FIRST_DRAFT, set })).toBeNull();
    expect(PotMoney({ config: null, draft: FIRST_DRAFT, set })).toBeNull();
    const shown = JSON.stringify(PotMoney({ config: on, draft: usdc, set }));
    expect(shown).toContain("Currency of the pot");
    expect(shown).toContain("Entries, the prize and every payout are in USDC.");
    expect(JSON.stringify(PotMoney({ config: on, draft: FIRST_DRAFT, set }))).toContain(
      "Entries, the prize and every payout are in SOL.",
    );
  });

  test("the draft names the same question in either money", () => {
    const world = { chain: { slot: 1n, epoch: 1_047n, unixTimestamp: 1_800_000_007n }, exponent: -8, pace: null };
    const a = askOf(FIRST_DRAFT, world);
    const b = askOf(usdc, world);
    expect(b).toEqual(a);
    // The money is not in the ask: the question key hashes it with the currency (`potKeyOf`), so a USDC pot is its own pot.
    if (!("ask" in a)) throw new Error("a gap");
    expect(R.potKeyOf(a.ask, R.Currency.Usdc, 1_800_000_007n, "devnet")).not.toEqual(
      R.potKeyOf(a.ask, R.Currency.Sol, 1_800_000_007n, "devnet"),
    );
  });
});

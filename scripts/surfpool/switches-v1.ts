/**
 * Purpose: the V1 switches and the kind in the switches rehearsal (scripts/surfpool/switches.ts; Sprint 37 lane s37c),
 *          as switches-acts.ts does the MVP's: USDC (a USDC Loaf; once off another USDC opening is refused while a join
 *          into the open one still lands, spec §5.13 line 669), CO_CREATOR (an opening naming a co-creator at 30%, then
 *          refused), and the PriceTouch kind turned off (no opening of it, `ReaderKindNotOpen`).
 * Version: 0.1.0
 * Sprint:  37 (V1 switch-on), lane s37c
 */
import { Side, SYSTEM_PROGRAM_ID } from "@brot/sdk/read";
import { ataAddress } from "@brot/sdk/tx";

import { expectOk } from "../validator/rpc";
import { setAccount } from "../validator/surfnet";
import { setAtaState } from "./usdc-world";
import { join, openPaid } from "./switches-open";
import { paidWithBakers, type Made } from "./switches-acts";
import { flip, refused, USD, wallet, type SwitchWorld } from "./switches-world";

/** USDC: a USDC Loaf; once off another USDC opening is refused, while a join into the open one still lands. */
export async function usdc(w: SwitchWorld, made: Made) {
  await flip(w, "USDC on", { on: ["usdc"] });
  const { campaign } = await paidWithBakers(w, made, "a USDC Loaf", { usdc: true });
  // Two more NO winners who cannot take a payout as is: one whose USDC account is gone, one whose account is frozen.
  const [missing, frozen] = [await wallet(w, 5n, 20n * USD), await wallet(w, 5n, 20n * USD)];
  for (const who of [missing, frozen])
    expectOk(await join(w, who, campaign, Side.No, 20n * USD, { usdc: true }), "a USDC NO join");
  await setAccount(w.rpc, await ataAddress(missing.address, w.mint), {
    lamports: 0n,
    data: new Uint8Array(),
    owner: SYSTEM_PROGRAM_ID,
  });
  await setAtaState(w, frozen.address, 2);
  made.usdcMissing = missing;
  made.usdcFrozen = frozen.address;
  made.parties.push(missing.address, frozen.address);
  await flip(w, "USDC off", { off: ["usdc"] });
  const creator = await wallet(w, 10n, 1_000n * USD);
  refused(w, (await openPaid(w, creator, { usdc: true })).sent, "FeatureDisabled", "a USDC opening with USDC off");
  const late = await wallet(w, 5n, 100n * USD);
  made.parties.push(creator.address, late.address);
  const sent = await join(w, late, campaign, Side.Yes, 10n * USD, { usdc: true });
  expectOk(sent, "a USDC join with USDC off still lands");
  made.campaigns.find((c) => c.campaign === campaign)!.parties.push(late.address);
}

/** CO_CREATOR: an opening that names a co-creator at 30%, then refused once off. */
export async function coCreator(w: SwitchWorld, made: Made) {
  await flip(w, "CO_CREATOR on", { on: ["co-creator"] });
  const co = await wallet(w, 1n);
  await paidWithBakers(w, made, "a co-created Loaf", { coCreator: { signer: co, shareBps: 3_000 } });
  await flip(w, "CO_CREATOR off", { off: ["co-creator"] });
  const [creator, co2] = [await wallet(w, 50n), await wallet(w, 1n)];
  made.parties.push(creator.address, co2.address);
  const sent = (await openPaid(w, creator, { coCreator: { signer: co2, shareBps: 3_000 } })).sent;
  refused(w, sent, "FeatureDisabled", "a co-created opening with CO_CREATOR off");
}

/** The kind: PriceTouch off, so no opening of it, whatever its origin. */
export async function kind(w: SwitchWorld, made: Made) {
  await flip(w, "kind PriceTouch off", { kindsOff: ["price-touch"] });
  const creator = await wallet(w, 50n);
  made.parties.push(creator.address);
  refused(w, (await openPaid(w, creator)).sent, "ReaderKindNotOpen", "a PriceTouch opening with its kind off");
}

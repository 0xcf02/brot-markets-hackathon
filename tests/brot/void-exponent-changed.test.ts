/**
 * Purpose: `ExponentChanged` (void reason 9, QUESTION-FORMATS-SPEC 1.0.2 section 5.3) through the binary: no team key
 *          gives it (`team_void_campaign` refuses the byte as `BadInstructionData`, as it refuses 6 to 8, and writes
 *          nothing), and a campaign whose reader recorded it settles as a house failure: the opening fee goes back with
 *          the prize and Brot keeps nothing. Needs the SBF build (devnet). Filter: `bun test tests/ -t "ExponentChanged"`.
 * Version: 0.1.0
 * Sprint:  45 (the void classes)
 */
import { describe, expect, test } from "bun:test";
import { lamports, type Address } from "@solana/kit";

import { initConfig, readCampaign, setTeam } from "./flows";
import * as I from "./instructions-settlement";
import * as P from "./program";
import { anyAddress, campaignOn, resolveWorld } from "./resolve-support";
import { collectFee, moved, settlePrize } from "./sealed-flows";
import { START_TIME, accountData, expectError, expectOk, send } from "./setup";

const NOTE = new Uint8Array(32).fill(9);

/** A world with a config and two team keys, and a campaign voided by `reason` in its review window. */
async function voided(reason: number, extra: Record<string, unknown> = {}) {
  const w = await resolveWorld();
  const { admin } = await initConfig(w);
  const [member] = await setTeam(w, admin, 2);
  const c = await campaignOn(w, P.ReaderKind.SupplyAtMost, await anyAddress(), 1_000_000n, {
    status: P.Status.InReview,
    poolYes: 0n,
    poolNo: 0n,
    extra: {
      outcome: P.Outcome.Void,
      void_reason: reason,
      review_ends_at: START_TIME + P.REVIEW_WINDOW_SECONDS,
      resolved_at: START_TIME,
      event_seq: 2n,
      ...extra,
    },
  });
  return { w, member, c, config: await P.configPda() };
}

describe("ExponentChanged, a house failure no signer gives", () => {
  test("a team key's void naming reason 9 is BadInstructionData and writes nothing", async () => {
    const { w, member, c, config } = await voided(P.VoidReason.StaleFeed);
    const before = accountData(w, c.campaign);
    for (const reason of [P.VoidReason.ExponentChanged, P.VoidReason.PoolTooQuiet]) {
      const ix = await I.teamVoidCampaignIx(member, config, c.campaign, { reason, noteHash: NOTE });
      expectError(await send(w, [ix]), "BadInstructionData");
    }
    expect(accountData(w, c.campaign)).toEqual(before);
  });

  test("a campaign voided with it returns the opening fee with the prize; Brot keeps nothing", async () => {
    const prize = 900_000_000n;
    const opening = 100_000_000n;
    const { w, member, c, config } = await voided(P.VoidReason.ExponentChanged, {
      prize_lamports: prize,
      opening_fee_lamports: opening,
    });
    // The vault holds what the books say: its rent, the prize and the opening fee.
    const vault = w.client.svm.getAccount(c.vault);
    if (!vault.exists) throw new Error("no vault");
    w.client.svm.setAccount({ ...vault, address: c.vault, lamports: lamports(vault.lamports + prize + opening) });
    expectOk(await send(w, [await I.teamConfirmResultIx(member, config, c.campaign)]));
    expect(readCampaign(w, c.campaign)).toMatchObject({ status: P.Status.Settled, settle_mode: 3 });
    const creator = readCampaign(w, c.campaign).creator as Address;
    const feeVault = await P.feeVaultPda();
    const kept = await moved(w, [feeVault], () => collectFee(w, c.campaign));
    const back = await moved(w, [creator], () => settlePrize(w, c.campaign, creator));
    expect([kept.gains[0], back.gains[0]]).toEqual([0n, prize + opening]);
  });
});

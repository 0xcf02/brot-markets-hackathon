/**
 * Purpose: the fee recipient's own account at `admin_initialize_config` and `admin_set_fee_recipient` in LiteSVM
 *          (Sprint 36's fix round, [FD 2026-10-31, Ronaldo]; the red team's finding 2): the last slot is the address
 *          the argument names and the System Program owns it; a token account, this program's PDA and a Squads-like
 *          multisig account are refused (6249); a wallet and an address nobody created are accepted. And the deploy
 *          scripts' own check (`scripts/deploy/fee-recipient.ts`, the coordinator's F9), derived from the target id.
 * Version: 0.0.1
 * Sprint:  36 (mainnet readiness), lane s36a
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner, type Address } from "@solana/kit";

import { checkFeeRecipient, ownAccounts } from "../../scripts/deploy/fee-recipient";
import { anyAddress, place, uninitialised } from "./checks-support";
import { DEFAULT_PARAMS, initConfig, readConfig } from "./flows";
import * as I from "./instructions";
import * as P from "./program";
import { expectError, expectOk, send, type World } from "./setup";

const RECIPIENT_SLOT_INIT = 7;
const RECIPIENT_SLOT_SET = 4;

/** A token account, a PDA of this program, a stand-in for a Squads multisig account: none takes a sweep back out. */
async function foreignAccounts(w: World): Promise<Address[]> {
  const out = [];
  for (const owner of [P.SPL_TOKEN_PROGRAM_ID, P.PROGRAM_ID, await anyAddress()]) {
    const address = await anyAddress();
    place(w, address, { owner, lamports: 2_039_280n, data: new Uint8Array(165) });
    out.push(address);
  }
  return out;
}

describe("the fee recipient's account", () => {
  test("fee_recipient_system: the initialization refuses a recipient another program owns", async () => {
    const { w, admin } = await uninitialised();
    const init = (feeRecipient: Address) =>
      I.initializeConfigIx({
        authority: w.upgradeAuthority,
        admin: admin.address,
        feeRecipient,
        params: DEFAULT_PARAMS,
      });
    for (const feeRecipient of await foreignAccounts(w)) {
      expectError(await send(w, [await init(feeRecipient)]), "FeeRecipientNotAllowed");
    }
    expect(w.client.svm.getAccount(await P.configPda()).exists).toBe(false);
    expectOk(await send(w, [await init(await anyAddress())])); // an address nobody created
  });

  test("fee_recipient_slot: the initialization refuses a recipient slot that is not the named address", async () => {
    const { w, init } = await uninitialised();
    const elsewhere = I.withSlot(init, RECIPIENT_SLOT_INIT, { address: await anyAddress() });
    expectError(await send(w, [elsewhere]), "FeeRecipientNotAllowed");
  });

  test("fee_recipient_system: set_fee_recipient refuses a recipient another program owns, or another slot", async () => {
    const w0 = await uninitialised();
    const { admin, feeRecipient } = await initConfig(w0.w);
    const w = w0.w;
    for (const other of await foreignAccounts(w)) {
      expectError(await send(w, [await I.setFeeRecipientIx(admin, other)]), "FeeRecipientNotAllowed");
    }
    const named = await anyAddress();
    const elsewhere = I.withSlot(await I.setFeeRecipientIx(admin, named), RECIPIENT_SLOT_SET, {
      address: await anyAddress(),
    });
    expectError(await send(w, [elsewhere]), "FeeRecipientNotAllowed");
    expect((await readConfig(w)).fee_recipient).toBe(feeRecipient.address);
    expectOk(await send(w, [await I.setFeeRecipientIx(admin, (await generateKeyPairSigner()).address)]));
  });

  test("the deploy scripts refuse zero, the target program's own accounts and a foreign owner", async () => {
    const other = await anyAddress();
    for (const own of await ownAccounts(other)) {
      await expect(checkFeeRecipient(own, { programId: other })).rejects.toThrow("6249");
    }
    expect(await ownAccounts(P.PROGRAM_ID)).toEqual([
      await P.configPda(),
      await P.feeVaultPda(),
      P.EVENT_AUTHORITY,
      P.PROGRAM_ID,
    ]);
    await expect(checkFeeRecipient("11111111111111111111111111111111" as Address)).rejects.toThrow("ZeroAddress");
    const ownerOf = async () => P.SPL_TOKEN_PROGRAM_ID;
    await expect(checkFeeRecipient(other, { ownerOf })).rejects.toThrow("System Program");
    await checkFeeRecipient(other, { ownerOf: async () => null });
    await checkFeeRecipient(other, { ownerOf: async () => P.SYSTEM_PROGRAM_ID });
  });
});

/**
 * Purpose: `user_open_campaign` refuses a wrong account in any of its ten slots, each with the
 *          error of the check that catches it (TP section 3.4.17): the creator's signature and
 *          write flag, the writable slots, the campaign and vault in one account, the System
 *          Program, the event slots, a config that is not the program's, look-alike PDAs, and a question
 *          marker at another address than its key's (Sprint 24).
 * Version: 0.1.0 (Sprint 24: the question slot at 4; the System Program and the event slots move by one)
 * Sprint:  02 (pot core on Pinocchio), lane D; 24. Runs after the SBF build (Wave 2).
 */
import { describe, test } from "bun:test";
import { AccountRole, generateKeyPairSigner } from "@solana/kit";

import * as I from "./instructions";
import { openingWorld, tryOpen, type OpeningWorld, type Tamper } from "./opening";
import * as P from "./program";
import { expectError, fundedWallet } from "./setup";
import type { BrotErrorName } from "./errors";

/** Slot indexes of `user_open_campaign` (programs/brot-markets/src/instructions/interface.rs). */
const SLOT = {
  creator: 0,
  config: 1,
  campaign: 2,
  vault: 3,
  question: 4,
  systemProgram: 7,
  eventAuthority: 8,
  program: 9,
};

const refused = async (w: OpeningWorld, name: BrotErrorName, tamper: Tamper) =>
  expectError((await tryOpen(w, w.creator, {}, { tamper })).sent, name);
const randomAddress = async () => (await generateKeyPairSigner()).address;

describe("open campaign refuses", () => {
  test("a creator that does not sign, or signs read-only", async () => {
    const w = await openingWorld();
    await refused(w, "MissingSignature", (ix) => I.withSlot(ix, SLOT.creator, { role: AccountRole.WRITABLE }));
    await refused(w, "NotWritable", (ix) => I.withSlot(ix, SLOT.creator, { role: AccountRole.READONLY_SIGNER }));
  });

  test("a read-only config, campaign, vault or question marker", async () => {
    const w = await openingWorld();
    for (const slot of [SLOT.config, SLOT.campaign, SLOT.vault, SLOT.question]) {
      await refused(w, "NotWritable", (ix) => I.withSlot(ix, slot, { role: AccountRole.READONLY }));
    }
  });

  test("the campaign passed again as its own vault", async () => {
    const w = await openingWorld();
    await refused(w, "DuplicateAccount", async (ix, args) =>
      I.withSlot(ix, SLOT.vault, { address: await P.campaignPda(args.id) }),
    );
  });

  test("a look-alike System Program and event slots", async () => {
    const w = await openingWorld();
    const other = await randomAddress();
    await refused(w, "WrongSystemProgram", (ix) => I.withSlot(ix, SLOT.systemProgram, { address: other }));
    await refused(w, "WrongEventAuthority", (ix) => I.withSlot(ix, SLOT.eventAuthority, { address: other }));
    await refused(w, "WrongProgramAccount", (ix) => I.withSlot(ix, SLOT.program, { address: other }));
  });

  test("a config the program does not own", async () => {
    const w = await openingWorld();
    const stranger = await fundedWallet(w, 1n);
    await refused(w, "WrongOwner", (ix) => I.withSlot(ix, SLOT.config, { address: stranger.address }));
  });

  test("a campaign or a vault at another id's address", async () => {
    const w = await openingWorld();
    await refused(w, "PdaMismatch", async (ix, args) =>
      I.withSlot(ix, SLOT.campaign, { address: await P.campaignPda(args.id + 1_000_000n) }),
    );
    await refused(w, "PdaMismatch", async (ix, args) =>
      I.withSlot(ix, SLOT.vault, { address: await P.vaultPda(await P.campaignPda(args.id + 1_000_000n)) }),
    );
  });

  test("a question marker that is not the PDA of the key the program computes (section 5.9)", async () => {
    const w = await openingWorld();
    // Another key's marker, a wallet, and the marker this question would have on a 60 s grid.
    const otherKey = await P.questionPda(new Uint8Array(32).fill(7));
    await refused(w, "PdaMismatch", (ix) => I.withSlot(ix, SLOT.question, { address: otherKey }));
    const wallet = await fundedWallet(w, 1n);
    await refused(w, "PdaMismatch", (ix) => I.withSlot(ix, SLOT.question, { address: wallet.address }));
    await refused(w, "PdaMismatch", async (_, args) => I.openCampaignIx(w.creator, args, { grid: 60 }));
  });
});

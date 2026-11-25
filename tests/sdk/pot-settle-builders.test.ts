/**
 * Purpose: the pot's settlement builders, byte for byte (QUESTION-FORMATS-SPEC 1.0.5 sections 5.1 and 7.2 to 7.5;
 *          Sprint 50's instructions 68 and 70 to 76): each SDK builder against the test kit's own encoder of the same
 *          instruction (tests/brot/stubs-v5.ts `SCAFFOLD`: `interface.rs`'s slots, independent of the Codama client),
 *          data and every slot with its role; the tally's join accounts after the listed slots; a USDC pot's token tail
 *          and its escrow slots, in the program's order; and the shapes a builder refuses. Needs no binary.
 *          Filter: `bun test tests/ -t "the pot's settlement builders"`.
 * Version: 0.1.0
 * Sprint:  50 (lane qw)
 */
import { describe, expect, test } from "bun:test";
import { AccountRole, generateKeyPairSigner, type Address, type Instruction } from "@solana/kit";

import * as R from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import * as P from "../brot/program";
import { stub, stubIx } from "../brot/stubs-v5";
import { shape } from "./cake-pairs";
import { KEY } from "./pot-pairs";

const RO = AccountRole.READONLY;
const RW = AccountRole.WRITABLE;
const fresh = async () => (await generateKeyPairSigner()).address;
const listed = (name: string) => stub(name).slots.length;
const tail = (ix: Instruction, name: string) => shape(ix).accounts.slice(listed(name));

describe("the pot's settlement builders", () => {
  test("the eight instructions: data and slots as the kit's", async () => {
    const who = await generateKeyPairSigner();
    const [other, answer] = [await fresh(), 4];
    const pot = await P.potPda(KEY);
    const potEntry = await P.potEntryPda(pot, who.address, answer);
    const at = {
      pot,
      potVault: await P.potVaultPda(pot),
      cake: await P.potCakePda(pot),
      question: await P.questionPda(KEY),
      potEntry,
      baker: who.address,
      creator: other,
      recipient: other,
      sponsor: other,
      rentPayer: other,
    };
    const kit = (name: string) => stubIx(stub(name), who, {}, at);
    const pairs: [string, Instruction][] = [
      ["PotTally", await T.buildPotTally({ pot, baker: who.address, answer, from: 0, to: 1 })],
      ["PotFinalize", await T.buildPotFinalize({ pot })],
      ["PotSettleEntry", await T.buildPotSettleEntry({ pot, baker: who.address, answer })],
      ["PotCollectFee", await T.buildPotCollectFee({ pot })],
      ["PotSettleCreatorShare", await T.buildPotSettleCreatorShare({ pot, creator: other })],
      ["PotSettlePrize", await T.buildPotSettlePrize({ pot, recipient: other })],
      ["PotSettleSponsorPrize", await T.buildPotSettleSponsorPrize({ pot, sponsor: other })],
      ["PotClose", await T.buildPotClose({ pot, rentPayer: other, question: at.question })],
    ];
    for (const [name, sdk] of pairs) {
      const kitIx = await kit(name);
      const withJoin =
        name === "PotTally" ? { ...shape(sdk), accounts: shape(sdk).accounts.slice(0, listed(name)) } : shape(sdk);
      expect([name, withJoin]).toEqual([name, shape(kitIx)]);
    }
    // The marker may be derived from the key instead of passed.
    const byKey = await T.buildPotClose({ pot, rentPayer: other, questionKey: KEY });
    expect(shape(byKey)).toEqual(shape(pairs[7]![1]));
  });

  test("the tally's joins follow the listed slots, writable, in index order", async () => {
    const who = await generateKeyPairSigner();
    const pot = await P.potPda(KEY);
    const entry = await P.potEntryPda(pot, who.address, 2);
    const ix = await T.buildPotTally({ pot, baker: who.address, answer: 2, from: 3, to: 6 });
    expect(tail(ix, "PotTally")).toEqual([
      [await P.potJoinPda(entry, 3), RW],
      [await P.potJoinPda(entry, 4), RW],
      [await P.potJoinPda(entry, 5), RW],
    ]);
    const base = { pot, baker: who.address, answer: 2 };
    await expect(T.buildPotTally({ ...base, from: 2, to: 2 })).rejects.toThrow("at least one join");
    await expect(T.buildPotTally({ ...base, from: 3, to: 1 })).rejects.toThrow("at least one join");
    await expect(T.buildPotTally({ ...base, from: -1, to: 1 })).rejects.toThrow("at least one join");
    await expect(T.buildPotTally({ ...base, answer: 256, from: 0, to: 1 })).rejects.toThrow("one byte");
  });

  test("a SOL pot's payouts add nothing after the listed slots", async () => {
    const who = await fresh();
    const pot = await P.potPda(KEY);
    const ixs: [string, Instruction][] = [
      ["PotSettleEntry", await T.buildPotSettleEntry({ pot, baker: who, answer: 0, escrow: true })],
      ["PotCollectFee", await T.buildPotCollectFee({ pot })],
      ["PotSettleCreatorShare", await T.buildPotSettleCreatorShare({ pot, creator: who, escrow: true })],
      ["PotSettlePrize", await T.buildPotSettlePrize({ pot, recipient: who })],
      ["PotSettleSponsorPrize", await T.buildPotSettleSponsorPrize({ pot, sponsor: who })],
      ["PotClose", await T.buildPotClose({ pot, rentPayer: who, questionKey: KEY })],
    ];
    for (const [name, ix] of ixs) expect([name, tail(ix, name)]).toEqual([name, []]);
  });

  test("a USDC pot: the token tail in the program's order, then the escrow slots of a held account", async () => {
    const [mint, baker, creator, sponsor] = [await fresh(), await fresh(), await fresh(), await fresh()];
    const pot = await P.potPda(KEY);
    const usdc = { mint };
    const head: [Address, AccountRole][] = [
      [P.SPL_TOKEN_PROGRAM_ID, RO],
      [mint, RO],
      [await R.vaultTokenAddress(pot), RW],
    ];
    const feeToken = await R.feeVaultTokenAddress(mint);
    const ata = (owner: Address) => T.ataAddress(owner, mint);
    const escrow = async (owner: Address): Promise<[Address, AccountRole][]> => [
      [P.SYSTEM_PROGRAM_ID, RO],
      [await P.feeVaultPda(), RW],
      [await R.escrowAddress(pot, owner, mint), RW],
    ];
    const entry = await T.buildPotSettleEntry({ pot, baker, answer: 1, usdc });
    expect(tail(entry, "PotSettleEntry")).toEqual([...head, [await ata(baker), RW], [feeToken, RW]]);
    const held = await T.buildPotSettleEntry({ pot, baker, answer: 1, usdc, escrow: true });
    expect(tail(held, "PotSettleEntry")).toEqual([
      ...head,
      [await ata(baker), RW],
      [feeToken, RW],
      ...(await escrow(baker)),
    ]);
    expect(tail(await T.buildPotCollectFee({ pot, usdc }), "PotCollectFee")).toEqual([...head, [feeToken, RW]]);
    expect(tail(await T.buildPotClose({ pot, rentPayer: baker, questionKey: KEY, usdc }), "PotClose")).toEqual([
      ...head,
      [feeToken, RW],
    ]);
    const share = await T.buildPotSettleCreatorShare({ pot, creator, usdc, escrow: true });
    expect(tail(share, "PotSettleCreatorShare")).toEqual([
      ...head,
      [await ata(creator), RW],
      ...(await escrow(creator)),
    ]);
    const prize = await T.buildPotSettlePrize({ pot, recipient: creator, usdc });
    expect(tail(prize, "PotSettlePrize")).toEqual([...head, [await ata(creator), RW]]);
    const sponsored = await T.buildPotSettleSponsorPrize({ pot, sponsor, usdc, escrow: true });
    expect(tail(sponsored, "PotSettleSponsorPrize")).toEqual([
      ...head,
      [await ata(sponsor), RW],
      ...(await escrow(sponsor)),
    ]);
  });

  test("the shapes a builder refuses", async () => {
    const pot = await P.potPda(KEY);
    await expect(T.buildPotClose({ pot, rentPayer: pot })).rejects.toThrow("question");
  });
});

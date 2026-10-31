/**
 * Purpose: the two instructions of other programs brot-rpc carries since Sprint 37 (lane s37c; src/shapes.ts), each in
 *          its exact shape only: a co-created opening's leading `AdvanceNonceAccount` and the payer's own USDC account
 *          (`CreateIdempotent`) of a configured mint pass; every other shape is refused, one case each: the advance
 *          after another instruction, another authority, a nonce of another derivation (another owner program), no
 *          opening, another System instruction, a second one, the wrong sysvar; `Create` instead of `CreateIdempotent`,
 *          another payer than the owner, another owner's account, a mint the relay does not carry, Token-2022, the
 *          creation after a program instruction, a second creation, an extra account. Through the relay, the mint list
 *          comes from `RELAY_USDC_MINTS` and a bad value stops the start. Built with the kit's raw instructions, as the
 *          relay's other tests (they may not import the SDK's `tx` half).
 * Version: 0.1.0
 * Sprint:  37 (V1 switch-on), lane s37c
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { AccountRole, address, createAddressWithSeed, type Address, type Instruction } from "@solana/kit";
import {
  ATA_PROGRAM_ID,
  COMPUTE_BUDGET_PROGRAM_ID,
  INSTRUCTION_DISCRIMINATOR as D,
  PROGRAM_ID,
  SPL_TOKEN_PROGRAM_ID,
  SYSTEM_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
} from "@brot/sdk/read";

import { loadRelayConfig } from "../src/config";
import { REFUSED } from "../src/relay";
import { ataAddress, cosignNonceAddress, RECENT_BLOCKHASHES_SYSVAR, USER_OPEN_WITH_CREDIT } from "../src/shapes";
import { checkTransaction } from "../src/transaction";
import { ix, setup, wire } from "./kit";

const CREATOR = address("8dCZPE6AkzS3k6eWnJh8MgGrDCbsYBqXukvXKPejqzmm");
const OTHER = address("42pr1LLptV4VSRhgK3TVLGE9M8rwyEc9tvAyvnyWhyxA");
const MINT = address("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
const MINTS = new Set<string>([MINT]);
const [W, R, WS, RS] = [
  AccountRole.WRITABLE,
  AccountRole.READONLY,
  AccountRole.WRITABLE_SIGNER,
  AccountRole.READONLY_SIGNER,
];
const meta = (a: Address, role: AccountRole) => ({ address: a, role });

async function advance(
  o: { authority?: Address; nonce?: Address; sysvar?: Address; data?: number[] } = {},
): Promise<Instruction> {
  const authority = o.authority ?? CREATOR;
  const nonce = o.nonce ?? (await cosignNonceAddress(authority));
  const sysvar = o.sysvar ?? address(RECENT_BLOCKHASHES_SYSVAR);
  return {
    programAddress: SYSTEM_PROGRAM_ID,
    accounts: [meta(nonce, W), meta(sysvar, R), meta(authority, RS)],
    data: Uint8Array.from(o.data ?? [4, 0, 0, 0]),
  };
}
const opening = (creator: Address, which: number = D.userOpenCampaign): Instruction => ({
  programAddress: PROGRAM_ID,
  accounts: [meta(creator, WS)],
  data: Uint8Array.of(which, 0, 0, 0),
});
async function createAta(
  o: {
    payer?: Address;
    owner?: Address;
    ata?: Address;
    mint?: Address;
    token?: Address;
    data?: number[];
    extra?: boolean;
  } = {},
) {
  const owner = o.owner ?? CREATOR;
  const mint = o.mint ?? MINT;
  const accounts = [
    meta(o.payer ?? owner, WS),
    meta(o.ata ?? (await ataAddress(owner, mint)), W),
    meta(owner, R),
    meta(mint, R),
    meta(SYSTEM_PROGRAM_ID, R),
    meta(o.token ?? SPL_TOKEN_PROGRAM_ID, R),
    ...(o.extra ? [meta(OTHER, R)] : []),
  ];
  return { programAddress: ATA_PROGRAM_ID, accounts, data: Uint8Array.from(o.data ?? [1]) } as Instruction;
}
const check = (ixs: Instruction[], payer: Address = CREATOR) => checkTransaction(wire(ixs, payer), MINTS);
const refused = async (ixs: Instruction[], reason: string, payer: Address = CREATOR) =>
  expect(await check(ixs, payer)).toEqual({ ok: false, reason });

describe("the relay's nonce advance", () => {
  test("a co-created opening on its creator's nonce passes, a credit opening too; every other shape is refused", async () => {
    expect(await check([await advance(), opening(CREATOR)])).toEqual({ ok: true, joinsOrOpens: true });
    expect(await check([await advance(), opening(CREATOR, USER_OPEN_WITH_CREDIT)])).toEqual({
      ok: true,
      joinsOrOpens: true, // since the fix round every opening is gated
    });
    const idl = JSON.parse(
      readFileSync(join(import.meta.dir, "../../../packages/sdk/src/idl/brot_markets.json"), "utf8"),
    );
    const credit = idl.instructions.find((i: { name: string }) => i.name === "UserOpenWithCredit");
    expect(credit.discriminant.value).toBe(USER_OPEN_WITH_CREDIT);
    const budget = ix(COMPUTE_BUDGET_PROGRAM_ID, 2);
    await refused([budget, await advance(), opening(CREATOR)], "a System instruction that is not the first");
    const other = await advance({ authority: OTHER, nonce: await cosignNonceAddress(CREATOR) });
    await refused([other, opening(CREATOR)], "a nonce whose authority is not the opening's creator");
    await refused(
      [await advance({ authority: OTHER }), opening(CREATOR)],
      "a nonce whose authority is not the opening's creator",
    );
    const foreign = await createAddressWithSeed({
      baseAddress: CREATOR,
      programAddress: PROGRAM_ID,
      seed: "brot-cosign",
    });
    await refused([await advance({ nonce: foreign }), opening(CREATOR)], "a nonce account other than the creator's");
    await refused([await advance(), opening(CREATOR), opening(CREATOR)], "a nonce advance without one opening");
    await refused([await advance(), ix(PROGRAM_ID, D.userJoinCampaign)], "a nonce advance without one opening");
    await refused(
      [await advance({ data: [2, 0, 0, 0] }), opening(CREATOR)],
      "a System instruction other than AdvanceNonceAccount",
    );
    await refused([await advance({ sysvar: OTHER }), opening(CREATOR)], "a nonce advance of another shape");
    await refused([await advance(), opening(CREATOR), ix(SYSTEM_PROGRAM_ID, 2)], "a second System instruction");
  });
});

describe("the relay's USDC account creation", () => {
  test("the payer's own account of a carried mint passes; every other shape is refused", async () => {
    const budget = ix(COMPUTE_BUDGET_PROGRAM_ID, 2);
    expect(await check([budget, await createAta()])).toEqual({ ok: true, joinsOrOpens: false });
    await refused(
      [await createAta({ data: [0] })],
      "an Associated Token Account instruction other than CreateIdempotent",
    );
    await refused([await createAta({ payer: OTHER })], "a token account created for another owner", OTHER);
    await refused(
      [await createAta({ ata: await ataAddress(OTHER, MINT) })],
      "a token account other than the owner's own",
    );
    const otherMint = address("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");
    await refused([await createAta({ mint: otherMint })], "a token account of a mint the relay does not carry");
    await refused([await createAta({ token: TOKEN_2022_PROGRAM_ID })], "a token account creation of another shape");
    await refused([await createAta({ extra: true })], "a token account creation of another shape");
    await refused([ix(PROGRAM_ID, 12), await createAta()], "a token account creation after another instruction");
    await refused([await createAta(), await createAta()], "a second token account creation");
    await refused([await createAta(), ix(SPL_TOKEN_PROGRAM_ID, 3)], "a program the relay does not carry");
    expect(await checkTransaction(wire([await createAta()], CREATOR))).toEqual({
      ok: false,
      reason: "a token account of a mint the relay does not carry",
    }); // no mint configured: the default
  });

  test("through the relay: RELAY_USDC_MINTS carries a mint, the default carries none, a bad value stops the start", async () => {
    const tx = wire([await createAta()], CREATOR);
    const send = { encoding: "base64" };
    const carried = setup({ env: { RELAY_USDC_MINTS: ` ${MINT} ` }, answer: () => ({ result: "sig" }) });
    expect((await carried.call("sendTransaction", [tx, send])).json.result).toBe("sig");
    const none = setup({ answer: () => ({ result: "sig" }) });
    expect((await none.call("sendTransaction", [tx, send])).json.error.code).toBe(REFUSED.program);
    expect(() => loadRelayConfig({ RELAY_UPSTREAM_URL: "https://x.test", RELAY_USDC_MINTS: "not-a-mint" })).toThrow(
      "RELAY_USDC_MINTS",
    );
  });
});

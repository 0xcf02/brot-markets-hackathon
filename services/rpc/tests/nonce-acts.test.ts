/**
 * Purpose: the co-creator nonce's three acts through brot-rpc (src/nonce-acts.ts; Sprint 37 lane s37c's fix round
 *          [FD 2026-10-31, Ronaldo]): its creation, its advance alone and its withdrawal pass in their exact shapes,
 *          after any ComputeBudget; each refusal has its case: another seed, another base, another authority, an
 *          unsigned authority, a withdrawal to another account, an extra instruction, the nonce through a lookup table,
 *          the wrong position (ComputeBudget after an act, the initialization before the creation), a rent above the cap.
 *          Built with the kit's raw instructions, as the relay's other tests.
 * Version: 0.1.0
 * Sprint:  37 (V1 switch-on), lane s37c
 */
import { describe, expect, test } from "bun:test";
import {
  AccountRole,
  address,
  appendTransactionMessageInstructions,
  blockhash,
  compileTransaction,
  compressTransactionMessageUsingAddressLookupTables,
  createAddressWithSeed,
  createNoopSigner,
  createTransactionMessage,
  getAddressEncoder,
  getBase64EncodedWireTransaction,
  getU32Encoder,
  getU64Encoder,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  type Address,
  type Instruction,
} from "@solana/kit";
import { COMPUTE_BUDGET_PROGRAM_ID, LIGHTHOUSE_PROGRAM_ID, SYSTEM_PROGRAM_ID } from "@brot/sdk/read";

import { RENT_SYSVAR } from "../src/nonce-acts";
import { cosignNonceAddress, RECENT_BLOCKHASHES_SYSVAR } from "../src/shapes";
import { checkTransaction } from "../src/transaction";
import { ix, wire } from "./kit";

const A = address("8dCZPE6AkzS3k6eWnJh8MgGrDCbsYBqXukvXKPejqzmm");
const B = address("42pr1LLptV4VSRhgK3TVLGE9M8rwyEc9tvAyvnyWhyxA");
const [W, R, WS, RS] = [
  AccountRole.WRITABLE,
  AccountRole.READONLY,
  AccountRole.WRITABLE_SIGNER,
  AccountRole.READONLY_SIGNER,
];
const meta = (a: Address | string, role: AccountRole) => ({ address: address(a), role });
const cat = (...parts: ArrayLike<number>[]) => Uint8Array.from(parts.flatMap((p) => Array.from(p)));
const [u32, u64, key] = [getU32Encoder(), getU64Encoder(), getAddressEncoder()];
const sys = (accounts: ReturnType<typeof meta>[], data: Uint8Array): Instruction => ({
  programAddress: SYSTEM_PROGRAM_ID,
  accounts,
  data,
});

async function create(o: { authority?: Address; base?: Address; seed?: string; rent?: bigint } = {}) {
  const authority = o.authority ?? A;
  const seed = o.seed ?? "brot-cosign";
  const nonce = await createAddressWithSeed({
    baseAddress: o.base ?? authority,
    programAddress: SYSTEM_PROGRAM_ID,
    seed,
  });
  const bytes = Array.from(seed, (c) => c.charCodeAt(0));
  const data = cat(
    u32.encode(3),
    key.encode(o.base ?? authority),
    u64.encode(BigInt(bytes.length)),
    bytes,
    u64.encode(o.rent ?? 1_447_680n),
    u64.encode(80n),
    key.encode(SYSTEM_PROGRAM_ID),
  );
  const init = sys(
    [meta(nonce, W), meta(RECENT_BLOCKHASHES_SYSVAR, R), meta(RENT_SYSVAR, R)],
    cat(u32.encode(6), key.encode(authority)),
  );
  return [sys([meta(authority, WS), meta(nonce, W)], data), init];
}
async function advance(o: { authority?: Address; nonce?: Address; signs?: boolean } = {}) {
  const authority = o.authority ?? A;
  const nonce = o.nonce ?? (await cosignNonceAddress(authority));
  return sys(
    [meta(nonce, W), meta(RECENT_BLOCKHASHES_SYSVAR, R), meta(authority, o.signs === false ? R : RS)],
    u32.encode(4) as Uint8Array,
  );
}
async function withdraw(o: { to?: Address; authority?: Address } = {}) {
  const authority = o.authority ?? A;
  const nonce = await cosignNonceAddress(authority);
  const accounts = [
    meta(nonce, W),
    meta(o.to ?? authority, W),
    meta(RECENT_BLOCKHASHES_SYSVAR, R),
    meta(RENT_SYSVAR, R),
    meta(authority, RS),
  ];
  return sys(accounts, cat(u32.encode(5), u64.encode(1_447_680n)));
}
const budget = ix(COMPUTE_BUDGET_PROGRAM_ID, 2);
const check = (ixs: Instruction[]) => checkTransaction(wire(ixs, A));
const refused = async (ixs: Instruction[], reason: string) => expect(await check(ixs)).toEqual({ ok: false, reason });

describe("the relay's co-creator nonce acts", () => {
  test("its creation, its advance alone and its withdrawal pass, after any ComputeBudget", async () => {
    const ok = { ok: true, joinsOrOpens: false } as const;
    expect(await check([budget, ...(await create())])).toEqual(ok);
    expect(await check([await advance()])).toEqual(ok);
    expect(await check([budget, budget, await withdraw()])).toEqual(ok);
  });

  test("every other shape is refused, one case each", async () => {
    await refused(await create({ seed: "brot-cosig2" }), "a nonce of another seed or base");
    await refused(await create({ base: B }), "a nonce of another seed or base");
    await refused(await create({ rent: 20_000_000n }), "a nonce funded above the SDK's cap");
    await refused(
      [await advance({ nonce: await cosignNonceAddress(B) })],
      "a nonce account other than its authority's",
    );
    const other = await advance({ authority: B, nonce: await cosignNonceAddress(A) }); // another authority, signing
    await refused([other], "a nonce account other than its authority's");
    await refused([await advance({ authority: B, signs: false })], "a nonce act whose authority does not sign");
    await refused([await withdraw({ to: B })], "a nonce withdrawn to another account than its authority");
    await refused([await advance(), ix(LIGHTHOUSE_PROGRAM_ID, 0)], "a nonce act with another instruction");
    await refused([await advance(), await withdraw()], "a nonce act with another instruction");
    await refused([await advance(), budget], "a nonce act with another instruction");
    const [c, i] = await create();
    await refused([i!, c!], "a nonce act with another instruction");
    await refused(
      [sys([meta(A, WS), meta(B, W)], cat(u32.encode(2), u64.encode(1n)))],
      "a System instruction the relay does not carry",
    );
  });

  test("the nonce named through a lookup table is refused", async () => {
    const nonce = await cosignNonceAddress(A);
    const message = pipe(
      createTransactionMessage({ version: 0 }),
      (m) => setTransactionMessageFeePayerSigner(createNoopSigner(A), m),
      (m) =>
        setTransactionMessageLifetimeUsingBlockhash(
          { blockhash: blockhash("11111111111111111111111111111111"), lastValidBlockHeight: 0n },
          m,
        ),
      (m) => appendTransactionMessageInstructions([advanceWith(nonce)], m),
      (m) =>
        compressTransactionMessageUsingAddressLookupTables(m, { [B]: [nonce, address(RECENT_BLOCKHASHES_SYSVAR)] }),
    );
    const result = await checkTransaction(getBase64EncodedWireTransaction(compileTransaction(message)));
    expect(result.ok).toBe(false);
  });
});

function advanceWith(nonce: Address): Instruction {
  return sys([meta(nonce, W), meta(RECENT_BLOCKHASHES_SYSVAR, R), meta(A, RS)], u32.encode(4) as Uint8Array);
}

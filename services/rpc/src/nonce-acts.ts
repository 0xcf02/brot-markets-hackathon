/**
 * Purpose: the co-creator nonce's three acts on their own, as brot-rpc carries them since the fix round of Sprint 37
 *          lane s37c [FD 2026-10-31, Ronaldo; to review with the partners]: the acts the site's creator panel sends
 *          (app/features/co-creator/cosign-acts.ts, the SDK's `buildNonceCreate`, `buildNonceAdvance` and
 *          `buildNonceWithdraw`), each only in its exact shape, in a transaction that holds nothing else but
 *          ComputeBudget, its ComputeBudget instructions first: its creation (`CreateAccountWithSeed` at
 *          `createWithSeed(authority, "brot-cosign", System)`, 80 bytes, owner System, funded by the authority with at
 *          most the SDK's `NONCE_RENT_CAP`, then `InitializeNonceAccount` naming that authority); its advance alone (which
 *          retires every link signed on it); its withdrawal to the authority itself. The authority signs; the nonce is
 *          its seed-derived address and no other. Pure but for the derivation; a refusal names the shape only.
 * Version: 0.1.0
 * Sprint:  37 (V1 switch-on), lane s37c
 */
import { getAddressDecoder, getU64Decoder, type Address } from "@solana/kit";
import { COMPUTE_BUDGET_PROGRAM_ID, SYSTEM_PROGRAM_ID } from "@brot/sdk/read";

import { accountsOf, exactly, isSigner, isWritable, programOf, type Compiled, type Message } from "./instructions";
import { COSIGN_NONCE_SEED, cosignNonceAddress, RECENT_BLOCKHASHES_SYSVAR } from "./shapes";

export const RENT_SYSVAR = "SysvarRent111111111111111111111111111111111";
/** The SDK's cap on the nonce's rent at its creation (`NONCE_RENT_CAP`, 0.01 SOL) and the nonce account's size. */
export const NONCE_RENT_CAP = 10_000_000n;
export const NONCE_ACCOUNT_LEN = 80n;
const ADVANCE = [4, 0, 0, 0];
const SEED = Array.from(COSIGN_NONCE_SEED, (c) => c.charCodeAt(0));
const OTHER = "a System instruction the relay does not carry";
const SHAPE = "a nonce act of another shape";

const u32 = (data: Uint8Array | undefined) =>
  data && data.length >= 4 ? new DataView(data.buffer, data.byteOffset).getUint32(0, true) : -1;
const keyAt = (data: Uint8Array, at: number) => getAddressDecoder().decode(data.subarray(at, at + 32));
const u64At = (data: Uint8Array, at: number) => getU64Decoder().decode(data.subarray(at, at + 8));

/** The creation's two instructions; null when they are its exact shape for `authority`. */
function creationProblem(
  m: Message,
  create: Compiled,
  init: Compiled,
  authority: string,
  nonce: string,
): string | null {
  const d = create.data!;
  if (d.length !== 4 + 32 + 8 + SEED.length + 8 + 8 + 32) return SHAPE;
  const at = 44 + SEED.length;
  if (keyAt(d, 4) !== authority || u64At(d, 36) !== BigInt(SEED.length) || !SEED.every((b, i) => d[44 + i] === b))
    return "a nonce of another seed or base";
  if (u64At(d, at) > NONCE_RENT_CAP) return "a nonce funded above the SDK's cap";
  if (u64At(d, at + 8) !== NONCE_ACCOUNT_LEN || keyAt(d, at + 16) !== SYSTEM_PROGRAM_ID) return SHAPE;
  const [payer, created] = accountsOf(m, create);
  const ci = create.accountIndices ?? [];
  if (ci.length !== 2 || payer !== authority || created !== nonce || !isWritable(m, ci[1]!)) return SHAPE;
  const id = init.data!;
  const [initNonce, blockhashes, rent] = accountsOf(m, init);
  if (id.length !== 36 || keyAt(id, 4) !== authority || (init.accountIndices ?? []).length !== 3) return SHAPE;
  if (initNonce !== nonce || blockhashes !== RECENT_BLOCKHASHES_SYSVAR || rent !== RENT_SYSVAR) return SHAPE;
  return null;
}

/** Why a transaction of System instructions (and ComputeBudget) is not one of the nonce's three lone acts; null if it is. */
export async function loneNonceProblem(m: Message): Promise<string | null> {
  const programs = m.instructions.map((ix) => programOf(m, ix));
  const firstAct = programs.findIndex((p) => p !== COMPUTE_BUDGET_PROGRAM_ID);
  if (firstAct === -1) return OTHER;
  const acts = m.instructions.slice(firstAct);
  if (programs.slice(firstAct).some((p) => p !== SYSTEM_PROGRAM_ID)) return "a nonce act with another instruction";
  const kinds = acts.map((ix) => u32(ix.data));
  const [first] = acts;
  const signerOf = (ix: Compiled, slot: number) => {
    const i = ix.accountIndices?.[slot];
    return i !== undefined && isSigner(m, i) ? (m.accounts[i] ?? null) : null;
  };
  if (acts.length === 2 && kinds[0] === 3 && kinds[1] === 6) {
    const authority = signerOf(first!, 0);
    if (authority === null) return "a nonce act whose authority does not sign";
    return creationProblem(m, first!, acts[1]!, authority, await cosignNonceAddress(authority as Address));
  }
  if (acts.length !== 1) return "a nonce act with another instruction";
  const accounts = accountsOf(m, first!);
  const indices = first!.accountIndices ?? [];
  if (kinds[0] === 4 && exactly(first!.data, ADVANCE)) {
    if (indices.length !== 3 || accounts[1] !== RECENT_BLOCKHASHES_SYSVAR) return SHAPE;
    const authority = signerOf(first!, 2);
    if (authority === null) return "a nonce act whose authority does not sign";
    if (accounts[0] !== (await cosignNonceAddress(authority as Address)) || !isWritable(m, indices[0]!))
      return "a nonce account other than its authority's";
    return null;
  }
  if (kinds[0] === 5 && first!.data!.length === 12) {
    if (indices.length !== 5 || accounts[2] !== RECENT_BLOCKHASHES_SYSVAR || accounts[3] !== RENT_SYSVAR) return SHAPE;
    const authority = signerOf(first!, 4);
    if (authority === null) return "a nonce act whose authority does not sign";
    if (accounts[1] !== authority) return "a nonce withdrawn to another account than its authority";
    if (accounts[0] !== (await cosignNonceAddress(authority as Address)) || !isWritable(m, indices[0]!))
      return "a nonce account other than its authority's";
    return null;
  }
  return OTHER;
}

/**
 * Purpose: posting K8's proof on the upgraded Pyth generation (QUESTION-FORMATS-SPEC 1.0.3 section 3.4: "the proof is
 *          the same whoever posts it and whenever"; knowledge-base/tecnologia/pyth-leitor-de-preco.md section 1.1):
 *          Wormhole's encoded VAA (`HDw2E7…`: the account created, `init_encoded_vaa`, `write_encoded_vaa`,
 *          `verify_encoded_vaa_v1` against its guardian set, `close_encoded_vaa`) and the receiver's (`rec2HH…`)
 *          `post_update` into a new account the poster signs for, fully verified, and `reclaim_rent` when it is no
 *          longer needed. The instructions only; the keeper's record duty (cake-price.ts) and the record script land
 *          them. No fee: the receiver's `single_update_fee_in_lamports` is zero on both clusters (the note, 1.5).
 * Version: 0.1.0
 * Sprint:  47 (lane qs: the Cake's price records; the record script)
 *
 * Every layout was read from a devnet poster's transactions on the upgraded generation (tests/fixtures/cake-tx/,
 * scripts/capture-cake-tx.ts) and is held to them by tests/pyth-post.test.ts: the Anchor discriminators
 * (`sha256("global:<name>")[0..8]`), the account lists, the encoded VAA's size (46 bytes of header, then the VAA), and
 * the PDAs (the receiver's `["config"]` and `["treasury", id]`, Wormhole's `["GuardianSet", index big-endian]`).
 */
import {
  AccountRole,
  address,
  getAddressEncoder,
  getProgramDerivedAddress,
  type Address,
  type Instruction,
  type TransactionSigner,
} from "@solana/kit";
import { PYTH_RECEIVER_ID, SYSTEM_PROGRAM_ID, hexToBytes } from "@brot/sdk/read";

import type { MerkleUpdate } from "./pyth-hermes";

export const WORMHOLE_ID = address("HDw2E7P8X1SkCyjvoGsfBGAVUutKcj874bXjHrpVYrVL");
/** The encoded VAA account's header before the VAA bytes. */
export const VAA_START = 46;

const D = {
  initEncodedVaa: hexToBytes("d1c1ad195bcab5da"),
  writeEncodedVaa: hexToBytes("c7d06eb1964c762a"),
  verifyEncodedVaaV1: hexToBytes("6738b1e5f0674449"),
  closeEncodedVaa: hexToBytes("30ddaec6e7079826"),
  postUpdate: hexToBytes("855fcfaf0b4f762c"),
  reclaimRent: hexToBytes("dac813c5e359c016"),
};

const text = new TextEncoder();
const pda = async (program: Address, seeds: Uint8Array[]) =>
  (await getProgramDerivedAddress({ programAddress: program, seeds }))[0];

export const receiverConfig = () => pda(PYTH_RECEIVER_ID, [text.encode("config")]);
export const receiverTreasury = (id: number) => pda(PYTH_RECEIVER_ID, [text.encode("treasury"), Uint8Array.of(id)]);
export function guardianSet(index: number) {
  const be = new Uint8Array(4);
  new DataView(be.buffer).setUint32(0, index, false);
  return pda(WORMHOLE_ID, [text.encode("GuardianSet"), be]);
}

const signerMeta = (signer: TransactionSigner, writable: boolean) => ({
  address: signer.address,
  role: writable ? AccountRole.WRITABLE_SIGNER : AccountRole.READONLY_SIGNER,
  signer,
});
const w = (at: Address) => ({ address: at, role: AccountRole.WRITABLE });
const r = (at: Address) => ({ address: at, role: AccountRole.READONLY });
const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) (out.set(p, at), (at += p.length));
  return out;
};
const u32 = (n: number) => {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n, true);
  return b;
};
const u64 = (n: bigint) => {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, n, true);
  return b;
};

/** The System Program's `CreateAccount` of the encoded VAA, owned by Wormhole, `VAA_START + vaa.length` bytes. */
export function createEncodedVaaIx(
  payer: TransactionSigner,
  vaa: TransactionSigner,
  lamports: bigint,
  vaaLength: number,
) {
  const data = concat(
    u32(0),
    u64(lamports),
    u64(BigInt(VAA_START + vaaLength)),
    getAddressEncoder().encode(WORMHOLE_ID) as Uint8Array,
  );
  return {
    programAddress: SYSTEM_PROGRAM_ID,
    accounts: [signerMeta(payer, true), signerMeta(vaa, true)],
    data,
  } as Instruction;
}

export const initEncodedVaaIx = (payer: TransactionSigner, vaa: Address): Instruction => ({
  programAddress: WORMHOLE_ID,
  accounts: [signerMeta(payer, false), w(vaa)],
  data: D.initEncodedVaa,
});

/** `write_encoded_vaa` of `bytes` at `index` of the VAA. */
export const writeEncodedVaaIx = (
  payer: TransactionSigner,
  vaa: Address,
  index: number,
  bytes: Uint8Array,
): Instruction => ({
  programAddress: WORMHOLE_ID,
  accounts: [signerMeta(payer, false), w(vaa)],
  data: concat(D.writeEncodedVaa, u32(index), u32(bytes.length), bytes),
});

export const verifyEncodedVaaIx = (payer: TransactionSigner, vaa: Address, set: Address): Instruction => ({
  programAddress: WORMHOLE_ID,
  accounts: [signerMeta(payer, false), w(vaa), r(set)],
  data: D.verifyEncodedVaaV1,
});

export const closeEncodedVaaIx = (payer: TransactionSigner, vaa: Address): Instruction => ({
  programAddress: WORMHOLE_ID,
  accounts: [signerMeta(payer, true), w(vaa)],
  data: D.closeEncodedVaa,
});

/** The receiver's `post_update` of one Merkle update into `account` (a new keypair), with `treasuryId`'s treasury. */
export async function postUpdateIx(
  payer: TransactionSigner,
  vaa: Address,
  update: Pick<MerkleUpdate, "message" | "proof">,
  account: TransactionSigner,
  treasuryId: number,
): Promise<Instruction> {
  const data = concat(
    D.postUpdate,
    u32(update.message.length),
    update.message,
    u32(update.proof.length),
    ...update.proof,
    Uint8Array.of(treasuryId),
  );
  const accounts = [
    signerMeta(payer, true),
    r(vaa),
    r(await receiverConfig()),
    w(await receiverTreasury(treasuryId)),
    signerMeta(account, true),
    r(SYSTEM_PROGRAM_ID),
    signerMeta(payer, false),
  ];
  return { programAddress: PYTH_RECEIVER_ID, accounts, data };
}

/** The receiver's `reclaim_rent`: the posted account closed, its rent to its write authority (the poster). */
export const reclaimRentIx = (payer: TransactionSigner, account: Address): Instruction => ({
  programAddress: PYTH_RECEIVER_ID,
  accounts: [signerMeta(payer, true), w(account)],
  data: D.reclaimRent,
});

/**
 * The encoded VAA's instructions, in transactions: the account created, initialized and written, then verified. The
 * VAA is written whole in the first transaction when it fits (`fits` measures one), else split at the largest prefix
 * that does, the rest written with the verification in the second.
 */
export async function vaaGroups(
  payer: TransactionSigner,
  vaaAccount: TransactionSigner,
  vaa: Uint8Array,
  lamports: bigint,
  set: Address,
  fits: (ixs: Instruction[]) => boolean,
): Promise<Instruction[][]> {
  const head = [
    createEncodedVaaIx(payer, vaaAccount, lamports, vaa.length),
    initEncodedVaaIx(payer, vaaAccount.address),
  ];
  const verify = verifyEncodedVaaIx(payer, vaaAccount.address, set);
  const whole = [...head, writeEncodedVaaIx(payer, vaaAccount.address, 0, vaa), verify];
  if (fits(whole)) return [whole];
  let cut = vaa.length - 1;
  while (cut > 0 && !fits([...head, writeEncodedVaaIx(payer, vaaAccount.address, 0, vaa.subarray(0, cut))])) cut -= 16;
  if (cut <= 0) throw new Error("the encoded VAA's first transaction cannot hold any of the VAA");
  const second = [writeEncodedVaaIx(payer, vaaAccount.address, cut, vaa.subarray(cut)), verify];
  return [[...head, writeEncodedVaaIx(payer, vaaAccount.address, 0, vaa.subarray(0, cut))], second];
}

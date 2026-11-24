/**
 * Purpose: an SPL stake pool's permissionless update, which the keeper runs for a Cake's pools in every epoch from
 *          E0 − 1 to E1 when nobody has (QUESTION-FORMATS-SPEC 1.0.3 section 3.4, needed by question 55): the
 *          validator list's balances (`UpdateValidatorListBalance`, tag 6, five validators an instruction [PROP]), then
 *          the pool's (`UpdateStakePoolBalance`, tag 7) with `CleanupRemovedValidatorEntries` (tag 8) in one
 *          transaction, as a devnet cranker sends them. The pool's and the list's bytes read here; the instructions
 *          built from them; nothing sent. Anyone may send them: the keeper signs only as the fee payer, no new key.
 * Version: 0.1.0
 * Sprint:  47 (lane qs: the Cake's stake pools)
 *
 * Layouts (the SPL stake pool program, `SPoo1Ku8…`), held to a devnet pool's captured transactions and accounts in
 * tests/fixtures/cake-tx/ by tests/stake-pool-update.test.ts: the pool's Borsh header (type 1, manager, staker,
 * deposit authority, the withdraw bump, then the validator list, the reserve, the pool mint, the manager's fee
 * account, the token program, the totals and `last_update_epoch` at byte 274); the list (type 2, `max_validators`,
 * then a u32 count of 73-byte entries: four u64 (active, transient, last update epoch, transient seed suffix), a u32
 * unused, the u32 validator seed suffix, the status byte, the vote account). The PDAs: the withdraw authority
 * `[pool, "withdraw"]`, a validator's stake `[vote, pool, suffix (u32, only when not zero)]`, its transient stake
 * `["transient", vote, pool, suffix (u64)]`.
 */
import {
  AccountRole,
  address,
  getAddressDecoder,
  getAddressEncoder,
  getProgramDerivedAddress,
  type Address,
  type Instruction,
} from "@solana/kit";
import { CLOCK_SYSVAR_ID, STAKE_POOL_PROGRAM_ID } from "@brot/sdk/read";

export const STAKE_HISTORY_SYSVAR = address("SysvarStakeHistory1111111111111111111111111");
export const STAKE_PROGRAM = address("Stake11111111111111111111111111111111111111");
/** Validators per `UpdateValidatorListBalance` [PROP: the SPL CLI's own batch; a devnet cranker sends four in one]. */
export const VALIDATORS_PER_UPDATE = 5;
const ENTRY = 73;
const LIST_HEADER = 9;

export type PoolKeys = {
  validatorList: Address;
  reserve: Address;
  poolMint: Address;
  managerFee: Address;
  tokenProgram: Address;
  lastUpdateEpoch: bigint;
};
export type ListedValidator = { vote: Address; validatorSuffix: number; transientSuffix: bigint };

const at32 = (data: Uint8Array, at: number) => getAddressDecoder().decode(data.subarray(at, at + 32));

/** The pool's keys and its last update's epoch; `null` for anything that is not a stake pool's layout. */
export function poolKeys(data: Uint8Array): PoolKeys | null {
  if (data.length < 282 || data[0] !== 1) return null;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  return {
    validatorList: at32(data, 98),
    reserve: at32(data, 130),
    poolMint: at32(data, 162),
    managerFee: at32(data, 194),
    tokenProgram: at32(data, 226),
    lastUpdateEpoch: view.getBigUint64(274, true),
  };
}

/** The validator list's entries (a prefix of the account is enough: the header and `count` entries). */
export function listedValidators(data: Uint8Array): ListedValidator[] {
  if (data.length < LIST_HEADER || data[0] !== 2) throw new Error("not a stake pool's validator list");
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const count = view.getUint32(5, true);
  if (data.length < LIST_HEADER + count * ENTRY) throw new Error(`the list read holds fewer than its ${count} entries`);
  return Array.from({ length: count }, (_, i) => {
    const at = LIST_HEADER + i * ENTRY;
    return {
      transientSuffix: view.getBigUint64(at + 24, true),
      validatorSuffix: view.getUint32(at + 36, true),
      vote: at32(data, at + 41),
    };
  });
}

/** How many bytes of a list with `count` entries to read. */
export const listBytes = (count: number) => LIST_HEADER + count * ENTRY;

const pda = async (seeds: Uint8Array[]) =>
  (await getProgramDerivedAddress({ programAddress: STAKE_POOL_PROGRAM_ID, seeds }))[0];
const key = (a: Address) => getAddressEncoder().encode(a) as Uint8Array;
const text = new TextEncoder();

export const withdrawAuthority = (pool: Address) => pda([key(pool), text.encode("withdraw")]);
export function validatorStake(pool: Address, v: ListedValidator) {
  const suffix = new Uint8Array(4);
  new DataView(suffix.buffer).setUint32(0, v.validatorSuffix, true);
  return pda(v.validatorSuffix === 0 ? [key(v.vote), key(pool)] : [key(v.vote), key(pool), suffix]);
}
export function transientStake(pool: Address, v: ListedValidator) {
  const suffix = new Uint8Array(8);
  new DataView(suffix.buffer).setBigUint64(0, v.transientSuffix, true);
  return pda([text.encode("transient"), key(v.vote), key(pool), suffix]);
}

const w = (at: Address) => ({ address: at, role: AccountRole.WRITABLE });
const r = (at: Address) => ({ address: at, role: AccountRole.READONLY });

/**
 * The update's instructions, in transactions: one per list chunk (none for a pool with no validator, as a devnet
 * cranker sends it), then the pool's balance with the cleanup.
 */
export async function poolUpdateGroups(pool: Address, keys: PoolKeys, listed: readonly ListedValidator[]) {
  const authority = await withdrawAuthority(pool);
  const groups: Instruction[][] = [];
  for (let start = 0; start < listed.length; start += VALIDATORS_PER_UPDATE) {
    const chunk = listed.slice(start, start + VALIDATORS_PER_UPDATE);
    const pairs = [];
    for (const v of chunk) pairs.push(w(await validatorStake(pool, v)), w(await transientStake(pool, v)));
    const data = new Uint8Array(6);
    data[0] = 6;
    new DataView(data.buffer).setUint32(1, start, true);
    const fixed = [r(pool), r(authority), w(keys.validatorList), w(keys.reserve), r(CLOCK_SYSVAR_ID)];
    const accounts = [...fixed, r(STAKE_HISTORY_SYSVAR), r(STAKE_PROGRAM), ...pairs];
    groups.push([{ programAddress: STAKE_POOL_PROGRAM_ID, accounts, data }]);
  }
  const balance: Instruction = {
    programAddress: STAKE_POOL_PROGRAM_ID,
    accounts: [
      w(pool),
      r(authority),
      w(keys.validatorList),
      r(keys.reserve),
      w(keys.managerFee),
      w(keys.poolMint),
      r(keys.tokenProgram),
    ],
    data: Uint8Array.of(7),
  };
  const cleanup: Instruction = {
    programAddress: STAKE_POOL_PROGRAM_ID,
    accounts: [r(pool), w(keys.validatorList)],
    data: Uint8Array.of(8),
  };
  groups.push([balance, cleanup]);
  return groups;
}

/**
 * Purpose: the heartbeat's dust swap (Sprint 43 section 1.4, item 2, approved as H(a) on 2026-11-09): a Raydium CPMM
 *          `swap_base_input` instruction that moves a dust amount through a pool-price campaign's pool, so its price
 *          record never goes more than the gap cap without an entry while the window runs. Built from the pool's own
 *          fields, never from a value the keeper chooses but the amount and the side.
 * Version: 0.1.0
 * Sprint:  43 (the pool-price kind)
 *
 * Source: `raydium-io/raydium-cp-swap` at `3d69122` (read 2026-11-11): `instructions/swap_base_input.rs` (the
 * accounts, in this order), `lib.rs` (`AUTH_SEED = "vault_and_lp_mint_auth_seed"`; the program ids), and the
 * instruction discriminator `sha256("global:swap_base_input")[..8]`. Arguments: `amount_in` u64, `minimum_amount_out`
 * u64. The swap writes the record with the price before it, so a dust swap in either direction keeps the record
 * current without moving the reading; the keeper alternates sides so its holdings stay even.
 */
import { AccountRole, getProgramDerivedAddress, type Address, type Instruction } from "@solana/kit";

/** `sha256("global:swap_base_input")[..8]`. */
export const SWAP_BASE_INPUT = new Uint8Array([0x8f, 0xbe, 0x5a, 0xda, 0xc4, 0x1e, 0x33, 0xde]);
export const AUTH_SEED = "vault_and_lp_mint_auth_seed";

/** The pool's side of a swap: its config, its two vaults, mints and their token programs, and its record. */
export type SwapPool = {
  program: Address;
  pool: Address;
  ammConfig: Address;
  vaults: [Address, Address];
  mints: [Address, Address];
  tokenPrograms: [Address, Address];
  record: Address;
};

/** What the keeper swaps: from side `from` (0 or 1) to the other, `amountIn` units, at least `minimumOut` back. */
export type DustSwap = {
  payer: Address;
  /** The keeper's token accounts for side 0 and side 1. */
  accounts: [Address, Address];
  from: 0 | 1;
  amountIn: bigint;
  minimumOut: bigint;
};

/** The pool program's authority over its vaults: `["vault_and_lp_mint_auth_seed"]`. */
export async function poolAuthority(program: Address): Promise<Address> {
  const [authority] = await getProgramDerivedAddress({
    programAddress: program,
    seeds: [new TextEncoder().encode(AUTH_SEED)],
  });
  return authority;
}

function u64(value: bigint): Uint8Array {
  const out = new Uint8Array(8);
  new DataView(out.buffer).setBigUint64(0, value, true);
  return out;
}

/** `swap_base_input`, its 13 accounts in the program's order. */
export async function buildDustSwap(pool: SwapPool, swap: DustSwap): Promise<Instruction> {
  const into: 0 | 1 = swap.from === 0 ? 1 : 0;
  const ro = (address: Address) => ({ address, role: AccountRole.READONLY });
  const rw = (address: Address) => ({ address, role: AccountRole.WRITABLE });
  return {
    programAddress: pool.program,
    accounts: [
      { address: swap.payer, role: AccountRole.READONLY_SIGNER },
      ro(await poolAuthority(pool.program)),
      ro(pool.ammConfig),
      rw(pool.pool),
      rw(swap.accounts[swap.from]),
      rw(swap.accounts[into]),
      rw(pool.vaults[swap.from]),
      rw(pool.vaults[into]),
      ro(pool.tokenPrograms[swap.from]),
      ro(pool.tokenPrograms[into]),
      ro(pool.mints[swap.from]),
      ro(pool.mints[into]),
      rw(pool.record),
    ],
    data: new Uint8Array([...SWAP_BASE_INPUT, ...u64(swap.amountIn), ...u64(swap.minimumOut)]),
  };
}

/** Whether the heartbeat swaps now: inside `[start − lead, deadline]`, or past the deadline with no swap since it,
 *  once `idle` seconds passed since the record's last update. `lead` is at least the gap cap (section 3.7). */
export function heartbeatDue(p: {
  now: bigint;
  lastUpdate: bigint;
  entriesCloseAt: bigint;
  deadlineAt: bigint;
  lead: bigint;
  idle: bigint;
}): boolean {
  const running = p.now >= p.entriesCloseAt - p.lead && (p.now <= p.deadlineAt || p.lastUpdate <= p.deadlineAt);
  return running && p.now - p.lastUpdate >= p.idle;
}

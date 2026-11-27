/**
 * Purpose: the radius a typed guess's keeper claims in `cake_resolve` (QUESTION-FORMATS-SPEC 1.0.5 sections 6.7 and 7.2; Sprint 52, lane qs;
 *          lane qp's interface section 0, rule (a)): computed from the PUBLIC joins alone, by the SDK's ONE function of the rule
 *          (`rightGuessRadius` and `guessEntryWeighted`, lane qw's, mirror of `math/pot_guess.rs`): never a second copy of it here. The inputs are the
 *          measured value (the Cake's first record), the pot's opening and entries close, and every join with its entry's guess, amount
 *          and time; a late join (`joined_at` at or after the Cake's `info_at`, which is never set for a guess) is dropped first. Two
 *          reads of the chain per pot, once (`getProgramAccounts` of the pot's joins by the join's pot field, then of its entries),
 *          kept in memory until the pot's Cake is resolved; nothing is read for a pot that is not a guess, one that is resolved, or an
 *          idle cluster. The bounds of the passes: `passBound` is the program's own, `ceil(log2(points))` of the grid.
 * Version: 0.1.0
 * Sprint:  52 (lane qs)
 */
import type { Address, Base58EncodedBytes } from "@solana/kit";
import {
  accountFilters,
  decodePot,
  decodePotJoin,
  guessEntryWeighted,
  PROGRAM_ID,
  rightGuessRadius,
  type Cake,
  type Pot,
  type SolanaRpc,
} from "@brot/sdk/read";

import { withRetry } from "./backoff";
import { bytesOf, type Raw } from "./campaigns";
import { fetchMany } from "./chain";
import { listPotEntries } from "./pot-chain";

/** The offset of `PotJoin.pot`: tag, version, bump, answer (4 bytes), then the entry's address (32). */
const JOIN_POT_OFFSET = 36n;

/** What the keeper reads of a guess pot to claim its radius: each entry's guess with its joins' amounts and times. */
export type GuessFacts = {
  measured: bigint;
  opensAt: bigint;
  entriesCloseAt: bigint;
  entries: { guess: bigint; joins: { amount: bigint; joinedAt: bigint }[] }[];
};

/** The pot's entries with their joins, from the chain; throws when a join's entry is not found (a partial read). */
export async function readGuessEntries(rpc: SolanaRpc, pot: Address): Promise<GuessFacts["entries"]> {
  const bytes = pot as unknown as Base58EncodedBytes;
  const filters = [
    ...accountFilters("potJoin"),
    { memcmp: { offset: JOIN_POT_OFFSET, bytes, encoding: "base58" as const } },
  ];
  const raw = (await withRetry(() =>
    rpc.getProgramAccounts(PROGRAM_ID, { encoding: "base64", filters }).send(),
  )) as unknown as Raw[];
  const found = await withRetry(() => listPotEntries(rpc, pot));
  const byEntry = new Map<string, GuessFacts["entries"][number]>(
    found.map((e) => [String(e.address), { guess: e.entry.guess, joins: [] }]),
  );
  for (const r of raw) {
    let join;
    try {
      join = decodePotJoin({ owner: r.account.owner, data: bytesOf(r.account.data) });
    } catch {
      continue; // not a join of this program: never trusted
    }
    if (join.pot !== pot) continue; // the filter is the RPC's word; the stored field is the program's
    const own = byEntry.get(String(join.entry));
    if (own === undefined) throw new Error(`a join's entry ${String(join.entry)} is not in the pot's entries`);
    own.joins.push({ amount: join.amount, joinedAt: join.joinedAt });
  }
  return [...byEntry.values()];
}

/** The radius to claim for a guess pot, from the facts: the SDK's rule (`rightGuessRadius`) on each entry's weighted early stake. */
export function claimOf(facts: GuessFacts, infoAt: bigint): bigint {
  const stakes = facts.entries.map((e) => ({
    guess: e.guess,
    weighted: guessEntryWeighted(e.joins, facts.opensAt, facts.entriesCloseAt, infoAt),
  }));
  return rightGuessRadius(stakes, facts.measured);
}

const claims = new WeakMap<object, Map<string, bigint>>();

/**
 * The claim for the pot whose Cake is `cake`: read once, remembered while the Cake is open (a retry of the resolution sends the same).
 * `holder` is the keeper's memory, which owns the cache.
 */
export async function guessClaim(
  holder: object,
  rpc: SolanaRpc,
  at: { address: Address; cake: Cake },
): Promise<bigint> {
  const cache = claims.get(holder) ?? claims.set(holder, new Map()).get(holder)!;
  const known = cache.get(at.address);
  if (known !== undefined) return known;
  const measure = at.cake.records[0]?.measure ?? 0n;
  const held = (await withRetry(() => fetchMany(rpc, [at.address]))).accounts.get(at.address) ?? null;
  if (held === null) throw new Error("the pot's account is not there");
  const pot: Pot = decodePot(held);
  const entries = await readGuessEntries(rpc, at.address);
  const facts = { measured: measure, opensAt: pot.opensAt, entriesCloseAt: pot.entriesCloseAt, entries };
  const radius = claimOf(facts, at.cake.infoAt);
  cache.set(at.address, radius);
  return radius;
}

/** Forgets the claims of pots whose Cake is no longer open. */
export function forgetClaims(holder: object, open: ReadonlySet<string>) {
  const cache = claims.get(holder);
  if (cache) for (const k of [...cache.keys()]) if (!open.has(k)) cache.delete(k);
}

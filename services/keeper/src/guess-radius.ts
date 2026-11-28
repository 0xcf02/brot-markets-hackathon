/**
 * Purpose: the radius a typed guess's keeper claims in `cake_resolve` (QUESTION-FORMATS-SPEC 1.0.5 sections 6.7 and 7.2; Sprint 52, lane qs;
 *          lane qp's interface section 0, rule (a)): computed from the PUBLIC joins alone, by the SDK's ONE function of the rule
 *          (`rightGuessRadius` and `guessEntryWeighted`, lane qw's, mirror of `math/pot_guess.rs`): never a second copy of it here. The inputs are the
 *          measured value (the Cake's first record), the pot's opening and entries close, and every join with its entry's guess, amount
 *          and time; a late join (`joined_at` at or after the Cake's `info_at`, which is never set for a guess) is dropped first. Two
 *          reads of the chain per pot, once (`getProgramAccounts` of the pot's joins by the join's pot field, then of its entries), BOTH at
 *          `confirmed` like the pot's own read (red team M1: the node's default is `finalized`, a minute or more behind), and the answer
 *          is compared with what the pot says it holds (`join_count`, `entry_count`): a truncated, lagging or empty answer, or a join that
 *          does not decode, is a FAILED READ, never a claim and never cached. The claim is kept in memory under the pot's address AND its
 *          opening (`opens_at`), pruned once the Cake is no longer open (`forgetClaims`, called by the Cake duties) and dropped when the
 *          resolution lands; nothing is read for a pot that is not a guess, one that is resolved, or an idle cluster. Failed reads have a
 *          counter of their own (`noteUnread`), not the resolution's (cake-resolve.ts). The bounds of the passes: `passBound` is the
 *          program's own, `ceil(log2(points))` of the grid.
 * Version: 0.3.0 (a measure at or below zero claims 0 and reads nothing; 0.2.0, the fix round: confirmed reads, the counts, the key, the prune, the unread counter; 0.1.0)
 * Sprint:  52 (lane qs)
 */
import type { Address, Base58EncodedBytes } from "@solana/kit";
import {
  accountFilters,
  decodePot,
  CakeState,
  decodePotJoin,
  Format,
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

/**
 * The pot's entries with their joins, from the chain at `confirmed`. Throws (a failed read) when a join does not decode, a join's
 * entry is not found, or, given `expected`, the number of joins or entries read is not the number the pot holds.
 */
export async function readGuessEntries(
  rpc: SolanaRpc,
  pot: Address,
  expected?: { joinCount: number; entryCount: number },
  minSlot?: bigint | null,
): Promise<GuessFacts["entries"]> {
  const bound = minSlot === null || minSlot === undefined ? {} : { minContextSlot: minSlot }; // Sprint 53 (L2): never an older node's answer
  const bytes = pot as unknown as Base58EncodedBytes;
  const filters = [
    ...accountFilters("potJoin"),
    { memcmp: { offset: JOIN_POT_OFFSET, bytes, encoding: "base58" as const } },
  ];
  const raw = (await withRetry(() =>
    rpc.getProgramAccounts(PROGRAM_ID, { encoding: "base64", commitment: "confirmed", filters, ...bound }).send(),
  )) as unknown as Raw[];
  const found = await withRetry(() => listPotEntries(rpc, pot, "confirmed", minSlot ?? undefined));
  const byEntry = new Map<string, GuessFacts["entries"][number]>(
    found.map((e) => [String(e.address), { guess: e.entry.guess, joins: [] }]),
  );
  let joins = 0;
  for (const r of raw) {
    const join = decodePotJoin({ owner: r.account.owner, data: bytesOf(r.account.data) }); // a join that does not decode fails the read
    if (join.pot !== pot) continue; // the filter is the RPC's word; the stored field is the program's
    const own = byEntry.get(String(join.entry));
    if (own === undefined) throw new Error(`a join's entry ${String(join.entry)} is not in the pot's entries`);
    own.joins.push({ amount: join.amount, joinedAt: join.joinedAt });
    joins++;
  }
  if (expected !== undefined && (joins !== expected.joinCount || found.length !== expected.entryCount))
    throw new Error(
      `a partial read: ${joins} of ${expected.joinCount} joins and ${found.length} of ${expected.entryCount} entries`,
    );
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

/** A claim's key: the pot AND its opening, so a pot opened again never takes the earlier opening's radius. */
export const claimKey = (pot: string, opensAt: bigint): string => `${pot}:${opensAt}`;

const claims = new WeakMap<object, Map<string, bigint>>();
const unread = new WeakMap<object, Map<string, { count: number; sinceMs: number }>>();
const of = <T>(store: WeakMap<object, Map<string, T>>, holder: object): Map<string, T> =>
  store.get(holder) ?? store.set(holder, new Map()).get(holder)!;

/** What the claim needs of the chain for one pot: its own times and every entry with its joins (read at `confirmed`, counts checked). */
export type ClaimReader = (
  rpc: SolanaRpc,
  pot: Address,
  minSlot?: bigint | null,
) => Promise<{ opensAt: bigint; entriesCloseAt: bigint; entries: GuessFacts["entries"] }>;

/** The chain's own reader: the pot's account, then its joins and entries, held to the counts the pot states. */
export const readClaimFacts: ClaimReader = async (rpc, address, minSlot) => {
  const held = (await withRetry(() => fetchMany(rpc, [address], minSlot ?? undefined))).accounts.get(address) ?? null;
  if (held === null) throw new Error("the pot's account is not there");
  const pot: Pot = decodePot(held);
  const counts = { joinCount: pot.joinCount, entryCount: pot.entryCount };
  const entries = await readGuessEntries(rpc, address, counts, minSlot);
  return { opensAt: pot.opensAt, entriesCloseAt: pot.entriesCloseAt, entries };
};

/**
 * The claim for the pot whose Cake is `cake`: read once, remembered while the Cake is open (a retry of the resolution sends the same).
 * `holder` is the keeper's memory, which owns the cache. Throws on a failed read, and caches nothing then. `read` is the chain's reader
 * unless a test gives its own.
 */
export async function guessClaim(
  holder: object,
  rpc: SolanaRpc,
  at: { address: Address; cake: Cake; opensAt: bigint; minSlot?: bigint | null },
  read: ClaimReader = readClaimFacts,
): Promise<bigint> {
  const [cache, key] = [of(claims, holder), claimKey(at.address, at.opensAt)];
  const known = cache.get(key);
  if (known !== undefined) return known;
  // A measure at or below zero is no price: the program voids the pot StaleFeed (a technical failure, everything back) and takes no claim, so
  // the keeper reads nothing and claims 0 (a negative radius is refused outright: BadInstructionData).
  const measured = at.cake.records[0]?.measure ?? 0n;
  if (measured <= 0n) return 0n;
  const facts = await read(rpc, at.address, at.minSlot);
  const claimed = claimOf({ measured, ...facts }, at.cake.infoAt);
  const radius = claimed < 0n ? 0n : claimed; // a distance is never negative; the program refuses a negative claim
  cache.set(key, radius);
  of(unread, holder).delete(key); // the read worked: its failures in a row start again
  return radius;
}

/** Forgets one pot's claim (its resolution landed). */
export const forgetClaim = (holder: object, pot: string, opensAt: bigint) => {
  of(claims, holder).delete(claimKey(pot, opensAt));
  of(unread, holder).delete(claimKey(pot, opensAt));
};

/** Forgets the claims (and unread counts) of every pot not in `open`, the keys of the guess pots whose Cake is still open. */
export function forgetClaims(holder: object, open: ReadonlySet<string>) {
  for (const store of [claims, unread] as const) {
    const cache = store.get(holder);
    if (cache) for (const k of [...cache.keys()]) if (!open.has(k)) cache.delete(k);
  }
}

/** A failed read of the pot's joins at `nowMs`: how many in a row, and since when. */
export function noteUnread(holder: object, key: string, nowMs: number) {
  const store = of(unread, holder);
  const now = store.get(key) ?? { count: 0, sinceMs: nowMs };
  const next = { count: now.count + 1, sinceMs: now.sinceMs };
  store.set(key, next);
  return { count: next.count, forMs: nowMs - next.sinceMs };
}

/** The claims held (a test's window). */
export const claimsHeld = (holder: object): string[] => [...of(claims, holder).keys()];

/** Prunes the claims to the guess pots of `pots` whose Cake is still open (a resolved, finalized or closed pot keeps none). */
export function pruneClaims(
  holder: object,
  pots: readonly { address: string; cake: Pick<Cake, "format" | "state" | "content"> | null }[] | null | undefined,
) {
  if (pots === null || pots === undefined) return; // Sprint 53 (L1): the cycle read no pots (a failed read): nothing is forgotten
  const open = pots.filter((p) => p.cake !== null && p.cake.format === Format.Guess && p.cake.state === CakeState.Open);
  forgetClaims(holder, new Set(open.map((p) => claimKey(p.address, p.cake!.content.opensAt))));
}

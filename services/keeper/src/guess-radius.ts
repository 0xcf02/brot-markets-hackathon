/**
 * Purpose: the radius a typed guess's keeper claims in `cake_resolve` and in EVERY `pot_guess_recount` (QUESTION-FORMATS-SPEC 1.0.6 sections
 *          6.7 and 7.2; Sprint 52, lane qs; Sprint 53, rule CN, decision D2): computed from PUBLIC data alone, by the SDK's ONE function of the
 *          rule (`rightGuessRadius(entries {guess, amount}, measured, countMin)`, lane qw's, mirror of `math/pot_guess.rs`): never a second copy
 *          of it here. The inputs are the measured value (the Cake's first record), the pot's `guessCountMin` and each wallet's guess and total
 *          stake (`PotEntry.amount`, in the pot's own unit); which wallets count (and the floor of two) is the function's. The joins are NOT read (`pot_tally`
 *          reads and CLOSES a join, so a pot in its recount passes has none: a claim read from them would fail exactly when it is needed): one read of the
 *          pot's account and one `getProgramAccounts` of its entries, once, both at `confirmed` like the pot's own read (red team M1: the node's default is
 *          `finalized`, a minute or more behind), and the answer is compared with what the pot says it holds (`entry_count`): a truncated, lagging or empty
 *          answer, or an entry that does not decode, is a FAILED READ, never a claim and never cached.
 *          The claim is kept in memory under the pot's address AND its
 *          opening (`opens_at`), pruned once the Cake is no longer open (`forgetClaims`, called by the Cake duties) and dropped when the
 *          resolution lands; nothing is read for a pot that is not a guess, one that is resolved, or an idle cluster. Failed reads have a
 *          counter of their own (`noteUnread`), not the resolution's (cake-resolve.ts). The bounds of the passes: `passBound` (guess-plan.ts) is the
 *          program's own, `floor(log2(distinct distances))` after the first.
 * Version: 0.4.0 (Sprint 53: rule CN; the stake is the entry's, the joins are not read; the claim outlives the resolution of a pot still counting; 0.3.0 a measure at or
 *          below zero claims 0 and reads nothing; 0.2.0, the fix round: confirmed reads, the counts, the key, the prune, the unread counter; 0.1.0)
 * Sprint:  52 (lane qs); 53
 */
import type { Address } from "@solana/kit";
import {
  decodePot,
  CakeState,
  Format,
  rightGuessRadius,
  type Cake,
  type Pot,
  type SolanaRpc,
} from "@brot/sdk/read";

import { withRetry } from "./backoff";
import { isPriceSource } from "./cake-rules";
import { clearUnread, pruneUnread } from "./claim-unread";
import { fetchMany } from "./chain";
import { GUESS_FAILED, GUESS_RUNNING } from "./guess-plan";
import { listPotEntries } from "./pot-chain";

/** What the keeper reads of a guess pot to claim its radius: each wallet's guess and total stake (the entry's), the pot's counting minimum. */
export type GuessFacts = { measured: bigint; countMin: bigint; entries: { guess: bigint; amount: bigint }[] };

/**
 * The pot's entries (each wallet's guess and total stake), from the chain at `confirmed`. Throws (a failed read) when the number of entries read is not the
 * number the pot holds, `expected` (required since the fix round, differential L3: an entry that does not decode is not listed, so without it a claim
 * would be computed from the entries that did). The joins are NOT read: the program closes a join once it is tallied, so a pot in its passes has
 * none, and rule CN needs only the entry's own stake and guess.
 */
export async function readGuessEntries(
  rpc: SolanaRpc,
  pot: Address,
  expected: { entryCount: number },
  minSlot?: bigint | null,
): Promise<GuessFacts["entries"]> {
  const found = await withRetry(() => listPotEntries(rpc, pot, "confirmed", minSlot ?? undefined)); // Sprint 53 (L2): never an older node's answer
  if (found.length !== expected.entryCount)
    throw new Error(`a partial read: ${found.length} of ${expected.entryCount} entries`);
  return found.map((e) => ({ guess: e.entry.guess, amount: e.entry.amount }));
}

/** The radius to claim for a guess pot, from the facts: the SDK's rule (`rightGuessRadius`, rule CN) on each wallet's guess and total stake. */
export const claimOf = (facts: GuessFacts): bigint =>
  rightGuessRadius(
    facts.entries.map((e) => ({ guess: e.guess, amount: e.amount })),
    facts.measured,
    facts.countMin,
  );

/** A claim's key: the pot AND its opening, so a pot opened again never takes the earlier opening's radius. */
export const claimKey = (pot: string, opensAt: bigint): string => `${pot}:${opensAt}`;

const claims = new WeakMap<object, Map<string, bigint>>();
const of = <T>(store: WeakMap<object, Map<string, T>>, holder: object): Map<string, T> =>
  store.get(holder) ?? store.set(holder, new Map()).get(holder)!;

export { noteUnread } from "./claim-unread";

/** What the claim needs of the chain for one pot: its counting minimum and every entry (read at `confirmed`, the count checked). */
export type ClaimReader = (
  rpc: SolanaRpc,
  pot: Address,
  minSlot?: bigint | null,
) => Promise<{ countMin: bigint; entries: GuessFacts["entries"] }>;

/** The chain's own reader: the pot's account, then its entries, held to the count the pot states. */
export const readClaimFacts: ClaimReader = async (rpc, address, minSlot) => {
  const held = (await withRetry(() => fetchMany(rpc, [address], minSlot ?? undefined))).accounts.get(address) ?? null;
  if (held === null) throw new Error("the pot's account is not there");
  const pot: Pot = decodePot(held);
  const entries = await readGuessEntries(rpc, address, { entryCount: pot.entryCount }, minSlot);
  return { countMin: pot.guessCountMin, entries };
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
  // A PRICE at or below zero is no price: the program voids the pot StaleFeed (a technical failure, everything back) and takes no claim, so the keeper
  // reads nothing and claims 0 (a negative radius is refused outright: BadInstructionData). Zero is a true value of every other source (a counter, a
  // stamp, a pool): its claim is read and computed like any other (the fix round, differential L4).
  const measured = at.cake.records[0]?.measure ?? 0n;
  if (measured <= 0n && isPriceSource(at.cake.subjects?.[0]?.source ?? -1)) return 0n;
  const facts = await read(rpc, at.address, at.minSlot);
  const claimed = claimOf({ measured, ...facts });
  const radius = claimed < 0n ? 0n : claimed; // a distance is never negative; the program refuses a negative claim
  cache.set(key, radius);
  clearUnread(holder, key); // the read worked: its failures in a row start again (the resolution's and the recount's)
  return radius;
}

/** The claim the keeper holds for the pot's opening (`opensAt`), or undefined (guess-budget.ts: the pass that carries it is not bounded). */
export const claimHeld = (holder: object, pot: string, opensAt: bigint): bigint | undefined => claims.get(holder)?.get(claimKey(pot, opensAt));

/** Forgets one pot's claim VALUE (read again when next needed); its unread counter is kept. */
export const dropClaim = (holder: object, pot: string, opensAt: bigint) => void of(claims, holder).delete(claimKey(pot, opensAt));

/** Forgets one pot's claim (its resolution landed). */
export const forgetClaim = (holder: object, pot: string, opensAt: bigint) => {
  dropClaim(holder, pot, opensAt);
  clearUnread(holder, claimKey(pot, opensAt));
};

/** Forgets the claims of every pot not in `open`, the keys of the guess pots still counting. (The unread counters have their own rule: claim-unread.ts.) */
export function forgetClaims(holder: object, open: ReadonlySet<string>) {
  const cache = claims.get(holder);
  if (cache) for (const k of [...cache.keys()]) if (!open.has(k)) cache.delete(k);
}

/** The claims held (a test's window). */
export const claimsHeld = (holder: object): string[] => [...of(claims, holder).keys()];

/**
 * Prunes the claims to the guess pots of `pots` whose Cake is still open, or whose passes are still running or failed (Sprint 53: every recount
 * carries the claim, and a pot another wallet resolved with a wrong radius reads it then); a confirmed, finalized or closed pot keeps none.
 */
export function pruneClaims(
  holder: object,
  pots: readonly {
    address: string;
    cake: Pick<Cake, "format" | "state" | "content"> | null;
    pot?: Pick<Pot, "guessState">;
  }[] | null | undefined,
  nowMs: number = Date.now(),
) {
  if (pots === null || pots === undefined) return; // Sprint 53 (L1): the cycle read no pots (a failed read): nothing is forgotten
  const counting = (p: (typeof pots)[number]) =>
    p.cake!.state === CakeState.Open ||
    (p.cake!.state === CakeState.Resolved && (p.pot?.guessState === GUESS_RUNNING || p.pot?.guessState === GUESS_FAILED));
  const guess = pots.filter((p) => p.cake !== null && p.cake.format === Format.Guess);
  const [open, key] = [guess.filter(counting), (p: (typeof pots)[number]) => claimKey(p.address, p.cake!.content.opensAt)];
  forgetClaims(holder, new Set(open.map(key)));
  // The unread counters are forgotten for a pot that is listed and done, never for one a cycle did not list (its hour goes on): claim-unread.ts.
  pruneUnread(holder, new Set(open.map(key)), new Set(guess.map(key)), nowMs);
}

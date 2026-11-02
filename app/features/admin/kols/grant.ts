/**
 * Purpose: a KOL's credits acts as the KOLs page prepares them (Sprint 33; V5-PROGRAM-SPEC 1.0.5 §5.2), without React:
 *          each built from the KOL's `OpeningCredits` record **read just before**, on its revision (A-9; Ronaldo,
 *          2026-10-26), so a grant approved late never applies over a newer one, never re-creates a removed KOL's
 *          record and never restores spent credits. A grant states the whole package (set, not add): the level's
 *          balances and the record's expiry (2027-03-16 for the Levain when there is no record yet). Only a wallet on
 *          the whitelist gets credits. A removal is a grant of zeros on the record as it is (its level and expiry
 *          kept), then `credits_close` only once the record has expired by the chain's clock, its rent back to its
 *          stored `rent_payer`. The ceiling per tier and the closing rule stay the program's (A-10). The three levels'
 *          packages, level 1's the default for a KOL joining, and the whitelist's 10-minute wait said with when the
 *          grant opens (Sprint 36, lane s36f1).
 * Version: 0.2.0 (Sprint 36: the level packages, level 1's included; the whitelist's wait; 0.1.0, Sprint 33)
 * Sprint:  33 (the team panel for v5); 36
 */
import { address, createNoopSigner, type Instruction } from "@solana/kit";
import { creditsAddress, decodeOpeningCredits, fetchRaw, type OpeningCredits, type SolanaRpc } from "@brot/sdk/read";
import { buildCreditsClose, buildCreditsSet, type CreditsGrant } from "@brot/sdk/tx";

/** The Levain's expiry (§5.2 [FD 2026-10-24]): 2027-03-16, 00:00 UTC [PROP: the day's first second]. */
export const LEVAIN_EXPIRES_AT = BigInt(Date.UTC(2027, 2, 16) / 1_000);

export type Package = { level: number; loaf: number; batch: number; bakery: number };

/**
 * The Levain's packages by level (V5-MONEY-AND-POINTS-FLOWS §3.11, D6): level 1's on joining the Levain, levels 2 and 3
 * at the ledger's goals (services/ledger/src/levain/goals.ts, `LEVELS`). A new level's package replaces the balance.
 */
export const LEVEL_PACKAGES: Readonly<Record<number, Package>> = {
  1: { level: 1, loaf: 5, batch: 1, bakery: 0 },
  2: { level: 2, loaf: 10, batch: 5, bakery: 1 },
  3: { level: 3, loaf: 15, batch: 10, bakery: 5 },
};

/** The package the panel starts from: the ledger's suggestion when a goal was reached, else level 1's (joining). */
export const startingPackage = (suggested: Package | null): Package => suggested ?? LEVEL_PACKAGES[1]!;

/** Whether a whitelist entry is on the list at `now`: added and in force (its effective time), never removed. */
export const onListAt = (k: { added_at: number; removed_at: number | null }, now: number): boolean =>
  k.added_at <= now && k.removed_at === null;

/**
 * The wait between a whitelist record and the grant it opens: the ledger's `REGISTRY_DELAY`
 * (services/ledger/src/record-rows.ts), 10 minutes after the ledger recorded it. The ledger's `added_at` is already
 * that effective time, so the panel shows it as when the grant opens, not as "since".
 */
export const WHITELIST_WAIT_SECS = 600;
/** The wait in words, from the constant: "10 minutes". */
export const WAIT_WORDS = `${WHITELIST_WAIT_SECS / 60} minutes`;

/** When a whitelist entry recorded but not yet in force opens to grants; null once it is in force, or removed. */
export const opensAt = (k: { added_at: number; removed_at: number | null }, now: number): number | null =>
  k.removed_at === null && k.added_at > now ? k.added_at : null;

/** The KOL's record as the chain holds it now; null when it has none. */
export async function readCredits(rpc: SolanaRpc, creator: string): Promise<OpeningCredits | null> {
  const raw = await fetchRaw(rpc, await creditsAddress(address(creator)));
  return raw ? decodeOpeningCredits(raw) : null;
}

/** The grant of `pkg` over `record` (or none): its revision as `expectedRevision`, its expiry kept. */
export const grantOf = (creator: string, pkg: Package, record: OpeningCredits | null): CreditsGrant => ({
  creator: address(creator),
  ...pkg,
  expiresAt: record?.expiresAt ?? LEVAIN_EXPIRES_AT,
  expectedRevision: record?.revision ?? 0,
});

/** A removal's zeroing over `record`: every balance 0, its level and expiry as they are; null without a record. */
export const zeroingOf = (creator: string, record: OpeningCredits | null): CreditsGrant | null =>
  record === null ? null : grantOf(creator, { level: record.level, loaf: 0, batch: 0, bakery: 0 }, record);

/** Why the record may not be closed now, or null: it must exist and have expired by the chain's clock. */
export function closeRefusal(record: OpeningCredits | null, chainNow: bigint): string | null {
  if (record === null) return "This KOL has no credits record";
  if (chainNow <= record.expiresAt) return "A removed KOL's record is closed only once it has expired";
  return null;
}

/** A KOL just put on the whitelist: the grant opens 10 minutes after the record, at `opens` (shown in UTC). */
export const waitNote = (opens: string) =>
  `The grant opens at ${opens}: a wallet put on the KOL whitelist can be granted credits ${WAIT_WORDS} after the record.`;

/**
 * Why `creator` may not get a grant now, or null: only a wallet on the whitelist does. `opens` (already formatted):
 * the whitelist record is in, and the grant waits for its effective time.
 */
export const grantRefusal = (onList: boolean, pkg: Package, opens: string | null = null): string | null =>
  !onList
    ? opens !== null
      ? waitNote(opens)
      : "Only a wallet on the KOL whitelist gets credits"
    : [pkg.loaf, pkg.batch, pkg.bakery].some((n) => !Number.isInteger(n) || n < 0) ||
        !(pkg.level >= 1 && pkg.level <= 3)
      ? "Whole balances and a level from 1 to 3"
      : null;

/** `credits_set` for `creator`, built from the record read now, with `signer` in the authority's slot. */
export async function buildGrant(
  rpc: SolanaRpc,
  signer: string,
  creator: string,
  pkg: Package | "zero",
): Promise<Instruction> {
  const record = await readCredits(rpc, creator);
  const grant = pkg === "zero" ? zeroingOf(creator, record) : grantOf(creator, pkg, record);
  if (grant === null) throw new Error("This KOL has no credits record to zero");
  return buildCreditsSet({ authority: createNoopSigner(address(signer)), grant });
}

/** `credits_close` for `creator`, its rent back to the record's stored payer; refused before the record expires. */
export async function buildClose(
  rpc: SolanaRpc,
  signer: string,
  creator: string,
  chainNow: bigint,
): Promise<Instruction> {
  const record = await readCredits(rpc, creator);
  const refused = closeRefusal(record, chainNow);
  if (refused) throw new Error(refused);
  return buildCreditsClose({
    authority: createNoopSigner(address(signer)),
    creator: address(creator),
    rentPayer: record!.rentPayer,
  });
}

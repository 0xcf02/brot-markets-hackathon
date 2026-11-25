/**
 * Purpose: what the keeper reads of the pots (QUESTION-FORMATS-SPEC 1.0.5 sections 3.4, 5.1 and 7.2; Sprint 50, lane qs),
 *          in as few calls as the chain allows and none while there is no pot to read (the free RPC plan: no pot, no
 *          read). A pot is found by one `getProgramAccounts` filtered by its size and tag (`accountFilters("pot")`),
 *          run only when a pot format is switched on in the config's formats section (`formatsEnabled` beyond the two
 *          formats of kind 19) or a pot is already known, and then at most once an hour (`DISCOVER_EVERY_MS`) [PROP: a new
 *          pot's first record is due within a 24-hour grace]; after a failure the wait doubles to a day. Each cycle
 *          then reads only the pots it knows, with their Cakes (`["pot_cake", pot]`, derived, never searched), in
 *          `getMultipleAccounts` chunks of 100, and forgets a pot whose account is gone (closed). A pot's entries are listed
 *          only when the plan needs them (settlement work), by the entry's pot at its offset 4, as a campaign's are.
 *          Every account is decoded by the SDK's loader, which refuses a wrong owner, size, tag or version: those are
 *          skipped and never trusted. Nothing here sends.
 * Version: 0.1.0
 * Sprint:  50 (lane qs: the pot)
 */
import type { Address, Base58EncodedBytes } from "@solana/kit";
import {
  accountFilters,
  decodeCake,
  decodePot,
  decodePotEntry,
  PROGRAM_ID,
  potCakeAddress,
  storedFormats,
  type Cake,
  type GlobalConfig,
  type Pot,
  type PotEntry,
  type SolanaRpc,
} from "@brot/sdk/read";

import { bytesOf, type Raw } from "./campaigns";
import { fetchMany } from "./chain";

/** One pot with its Cake (null when the Cake does not read: it is closed with the pot, or refused by its loader). */
export type PotAt = { address: Address; pot: Pot; cakeAt: Address; cake: Cake | null };
export type PotEntryAt = { address: Address; entry: PotEntry; lamports: bigint };

/** Formats 0 and 1 are kind 19's (a duel, an over/under); any other bit of `formatsEnabled` opens a pot. */
const POT_FORMATS_MASK = ~0b11;
/** The wait between two discoveries, and the longest after failures [PROP]. */
export const DISCOVER_EVERY_MS = 3_600_000;
const DISCOVER_MAX_MS = 24 * 3_600_000;
/** The offset of `PotEntry.pot`: tag, version, bump and `answer` come first (state/pot_entry.rs). */
const ENTRY_POT_OFFSET = 4n;

/** What the keeper remembers of the pots across cycles: the ones it knows and when it next looks for new ones. */
export type PotScan = { known: Set<string>; nextAt: number; failures: number };
export const createPotScan = (): PotScan => ({ known: new Set(), nextAt: 0, failures: 0 });

/** Whether the config switches any pot format on: false for a config with no formats section set (fail closed). */
export function potFormatsOn(config: GlobalConfig | null): boolean {
  const section = config === null ? null : storedFormats(config);
  return section !== null && (section.formatsEnabled & POT_FORMATS_MASK) !== 0;
}

/** Every pot account of the program, decoded; anything else of that size is skipped. */
export async function listAllPots(rpc: SolanaRpc): Promise<{ address: Address; pot: Pot }[]> {
  const raw = await rpc
    .getProgramAccounts(PROGRAM_ID, { encoding: "base64", filters: [...accountFilters("pot")] })
    .send();
  const found: { address: Address; pot: Pot }[] = [];
  for (const { pubkey, account } of raw) {
    try {
      found.push({ address: pubkey, pot: decodePot({ owner: account.owner, data: bytesOf(account.data) }) });
    } catch {
      continue; // not a pot of this program (wrong owner, tag or version): skipped, never read further
    }
  }
  return found;
}

/**
 * The pots this cycle works on: a discovery when one is due and wanted, then the known pots read with their Cakes. An
 * empty answer when nothing is known and nothing is wanted: no call at all.
 */
export async function readPots(
  rpc: SolanaRpc,
  scan: PotScan,
  config: GlobalConfig | null,
  nowMs: number,
): Promise<PotAt[]> {
  if (scan.known.size === 0 && !potFormatsOn(config)) return [];
  if (nowMs >= scan.nextAt) {
    try {
      const found = await listAllPots(rpc);
      for (const { address } of found) scan.known.add(address);
      [scan.failures, scan.nextAt] = [0, nowMs + DISCOVER_EVERY_MS];
    } catch (error) {
      scan.failures += 1;
      scan.nextAt = nowMs + Math.min(DISCOVER_MAX_MS, DISCOVER_EVERY_MS * 2 ** scan.failures);
      if (scan.known.size === 0) throw error;
    }
  }
  const pots = [...scan.known] as Address[];
  const cakes = await Promise.all(pots.map((pot) => potCakeAddress(pot)));
  const { accounts } = await fetchMany(rpc, [...pots, ...cakes]);
  const out: PotAt[] = [];
  for (const [i, address] of pots.entries()) {
    const held = accounts.get(address) ?? null;
    let pot: Pot | null = null;
    try {
      pot = held === null ? null : decodePot(held);
    } catch {
      pot = null;
    }
    if (pot === null) {
      scan.known.delete(address); // closed (or never a pot of this program): forgotten
      continue;
    }
    const heldCake = accounts.get(cakes[i]!) ?? null;
    let cake: Cake | null = null;
    try {
      cake = heldCake === null ? null : decodeCake(heldCake);
    } catch {
      cake = null;
    }
    out.push({ address, pot, cakeAt: cakes[i]!, cake });
  }
  return out;
}

/** The entries of `pot` that still exist (a settled entry is closed), in no particular order. */
export async function listPotEntries(rpc: SolanaRpc, pot: Address): Promise<PotEntryAt[]> {
  const bytes = pot as unknown as Base58EncodedBytes;
  const filters = [
    ...accountFilters("potEntry"),
    { memcmp: { offset: ENTRY_POT_OFFSET, bytes, encoding: "base58" as const } },
  ];
  const raw = (await rpc.getProgramAccounts(PROGRAM_ID, { encoding: "base64", filters }).send()) as unknown as Raw[];
  const found: PotEntryAt[] = [];
  for (const r of raw) {
    try {
      const entry = decodePotEntry({ owner: r.account.owner, data: bytesOf(r.account.data) });
      // The filter is the RPC's word; the stored field is the program's.
      if (entry.pot === pot) found.push({ address: r.pubkey, entry, lamports: BigInt(r.account.lamports) });
    } catch {
      continue;
    }
  }
  return found;
}

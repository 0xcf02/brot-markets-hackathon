/**
 * Purpose: what the keeper reads of the pots (QUESTION-FORMATS-SPEC 1.0.5 sections 3.4, 5.1 and 7.2; Sprint 50, lane qs),
 *          in as few calls as the chain allows and none while there is no pot to read (the free RPC plan: no pot, no
 *          read). A pot is found by one `getProgramAccounts` filtered by its size and tag (`accountFilters("pot")`),
 *          run only when a pot format is switched on in the config's formats section (`formatsEnabled` beyond the two
 *          formats of kind 19) or a pot is already known, and then at most once an hour, or a quarter of the config's
 *          price grace when that is shorter (`discoverEveryMs`): a price pot's baseline window opens at its opening and
 *          lasts the grace (3,600 s at least), so a pot is found well inside it [PROP]. A discovery is retried within the
 *          cycle (`withRetry`); a failed one is logged, alerted after `DISCOVER_ALERT_AFTER` in a row, and tried again
 *          after 1 minute doubling to a quarter of the smallest grace (`DISCOVER_FAIL_MAX_MS`, 15 minutes); the first
 *          success returns it to its cadence. Each cycle then reads only the pots it knows, with their Cakes
 *          (`["pot_cake", pot]`, derived, never searched), in `getMultipleAccounts` chunks of 100 (retried), and forgets a
 *          pot only after two reads in a row found its account gone (a lagging node answers null for a live account). A
 *          pot's entries are listed only when the plan needs them (settlement work), by the entry's pot at its offset 4,
 *          as a campaign's are. Every account is decoded by the SDK's loader, which refuses a wrong owner, size, tag or
 *          version: those are skipped and never trusted. Nothing here sends.
 * Version: 0.2.0 (the fix round: the discovery retried, capped and alerted, a pot forgotten on a second read; 0.1.0)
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
  QUESTION_CONSTANTS,
  storedFormats,
  type Cake,
  type GlobalConfig,
  type Pot,
  type PotEntry,
  type SolanaRpc,
} from "@brot/sdk/read";

import type { Alerter } from "./alert";
import { withRetry } from "./backoff";
import { bytesOf, type Raw } from "./campaigns";
import { fetchMany } from "./chain";

/** One pot with its Cake (null when the Cake does not read: it is closed with the pot, or refused by its loader). */
export type PotAt = { address: Address; pot: Pot; cakeAt: Address; cake: Cake | null };
export type PotEntryAt = { address: Address; entry: PotEntry; lamports: bigint };

/** Formats 0 and 1 are kind 19's (a duel, an over/under); any other bit of `formatsEnabled` opens a pot. */
const POT_FORMATS_MASK = ~0b11;
/** The longest wait between two discoveries (the cadence), and the waits after a failure [PROP]. */
export const DISCOVER_EVERY_MS = 3_600_000;
export const DISCOVER_FAIL_FIRST_MS = 60_000;
/** A quarter of the smallest price grace a pot can have (3,600 s): a failed discovery never waits longer. */
export const DISCOVER_FAIL_MAX_MS = (QUESTION_CONSTANTS.PRICE_GRACE_SECS_MIN * 1_000) / 4;
/** Failed discoveries in a row before `pot_read_failed` is raised. */
export const DISCOVER_ALERT_AFTER = 3;
/** Reads in a row that find a known pot's account gone before it is forgotten. */
const GONE_READS = 2;
/** The offset of `PotEntry.pot`: tag, version, bump and `answer` come first (state/pot_entry.rs). */
const ENTRY_POT_OFFSET = 4n;

/** What the keeper remembers of the pots across cycles: the ones it knows, when it next looks for new ones, and the
 *  reads in a row that found a known pot gone. */
export type PotScan = { known: Set<string>; nextAt: number; failures: number; gone: Map<string, number> } & {
  quiet?: { pots: PotAt[]; atMs: number } | null; // Sprint 52's fix round: the last read's list, kept while every pot is quiet (pot-pace.ts)
};
export const createPotScan = (): PotScan => ({ known: new Set(), nextAt: 0, failures: 0, gone: new Map() });

/** Where a failed discovery is told: the journal, and an alert once it keeps failing. */
export type PotObserve = {
  log: (event: string, fields: Record<string, unknown>) => void;
  alerter?: Pick<Alerter, "alert"> | null;
};

/** Whether the config switches any pot format on: false for a config with no formats section set (fail closed). */
export function potFormatsOn(config: GlobalConfig | null): boolean {
  const section = config === null ? null : storedFormats(config);
  return section !== null && (section.formatsEnabled & POT_FORMATS_MASK) !== 0;
}

/** The wait between two discoveries: an hour, or a quarter of the config's price grace when that is shorter. */
export function discoverEveryMs(config: GlobalConfig | null): number {
  const section = config === null ? null : storedFormats(config);
  const set = section !== null && section.sectionSet;
  const grace = set ? section.priceGraceSecs : QUESTION_CONSTANTS.PRICE_GRACE_SECS_MIN;
  return Math.min(DISCOVER_EVERY_MS, (Math.max(grace, QUESTION_CONSTANTS.PRICE_GRACE_SECS_MIN) * 1_000) / 4);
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

/** One cycle's discovery, when due: a failure is told and backs off, and is thrown only while no pot is known. */
async function discover(rpc: SolanaRpc, scan: PotScan, config: GlobalConfig | null, nowMs: number, o?: PotObserve) {
  try {
    const found = await withRetry(() => listAllPots(rpc));
    for (const { address } of found) scan.known.add(address);
    [scan.failures, scan.nextAt] = [0, nowMs + discoverEveryMs(config)];
  } catch (error) {
    scan.failures += 1;
    scan.nextAt = nowMs + Math.min(DISCOVER_FAIL_MAX_MS, DISCOVER_FAIL_FIRST_MS * 2 ** (scan.failures - 1));
    o?.log("pot-discovery", {
      failures: scan.failures,
      detail: error instanceof Error ? error.message : String(error),
    });
    if (scan.failures >= DISCOVER_ALERT_AFTER)
      o?.alerter?.alert("pot_read_failed", "discovery", { failures: scan.failures });
    if (scan.known.size === 0) throw error;
  }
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
  observe?: PotObserve,
): Promise<PotAt[]> {
  if (scan.known.size === 0 && !potFormatsOn(config)) return [];
  if (nowMs >= scan.nextAt) await discover(rpc, scan, config, nowMs, observe);
  const pots = [...scan.known] as Address[];
  const cakes = await Promise.all(pots.map((pot) => potCakeAddress(pot)));
  const { accounts } = await withRetry(() => fetchMany(rpc, [...pots, ...cakes]));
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
      // Closed (or never a pot of this program), but a lagging node answers null for a live account: a second read says.
      const reads = (scan.gone.get(address) ?? 0) + 1;
      if (reads < GONE_READS) scan.gone.set(address, reads);
      else {
        scan.known.delete(address);
        scan.gone.delete(address);
      }
      continue;
    }
    scan.gone.delete(address);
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
export async function listPotEntries(
  rpc: SolanaRpc,
  pot: Address,
  commitment?: "confirmed" | "finalized",
  minSlot?: bigint,
): Promise<PotEntryAt[]> {
  const bytes = pot as unknown as Base58EncodedBytes;
  const filters = [
    ...accountFilters("potEntry"),
    { memcmp: { offset: ENTRY_POT_OFFSET, bytes, encoding: "base58" as const } },
  ];
  const base = { encoding: "base64" as const, filters }; // the commitment only when asked (the guess claim's, at confirmed)
  const bound = minSlot === undefined ? {} : { minContextSlot: minSlot }; // Sprint 53 (L2): the claim's reads are never an older node's
  const options = { ...base, ...(commitment === undefined ? {} : { commitment }), ...bound };
  const raw = (await rpc.getProgramAccounts(PROGRAM_ID, options).send()) as unknown as Raw[];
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

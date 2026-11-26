/**
 * Purpose: the accounts a race adds to a pot's opening and join in the signed-bytes summary (QUESTION-FORMATS-SPEC 1.0.6
 *          sections 3.4 and 6.8; Sprint 51): an opening of a race on ABSOLUTE targets passes the sponsored price account of each
 *          subject after the listed accounts and before a USDC tail, derived here from the feed indexes the bytes name
 *          (`opening_new::levels`); a join of a race on Pyth prices passes the same accounts, one per subject in subject order,
 *          before its tail (`join_race::split`), which the bytes do not name (the pot's Cake does): the screen that read the Cake
 *          supplies the CAKE (`PotCtx.cakes`) and the accounts are derived here from its feeds, never taken from the caller
 *          (fix round, red team L2). Each is read-only. A race on percent targets takes none at an opening, and neither does any
 *          other format.
 * Version: 0.2.0 (the join's accounts derived from the Cake; 0.1.0)
 * Sprint:  51 (lane qw)
 */
import { AccountRole, type Address } from "@solana/kit";

import type { Cake } from "../idl/generated/accounts";
import { Format, SubjectSource } from "../idl/generated/types";
import { bytesToHex } from "../read/bytes";
import { usedSubjects } from "../read/cake";
import type { Cluster } from "../read/clusters";
import { isPriceRace } from "../read/validate/pot-join-race";
import { feedsOf } from "../read/feeds";
import { PYTH_PUSH_ORACLE_ID, PYTH_SHARD } from "../read/constants";
import { findPdaSync } from "./summary-vault";

type Meta = { address: Address; role: AccountRole };

/** A feed's sponsored price account, derived from its feed id (`sponsored_account`). */
export function sponsoredOf(feedIdHex: string): string | null {
  const shard = Uint8Array.of(PYTH_SHARD & 0xff, (PYTH_SHARD >> 8) & 0xff);
  const feed = Uint8Array.from(feedIdHex.match(/../g)!.map((b) => Number.parseInt(b, 16)));
  return findPdaSync([shard, feed], PYTH_PUSH_ORACLE_ID);
}

/**
 * The accounts a join of a race on Pyth prices passes first, one a subject in subject order, derived from the Cake's OWN feeds
 * (the way an opening's are derived from the bytes): the caller supplies the Cake, never the accounts. None for any other Cake.
 */
export function raceJoinLead(cake: Pick<Cake, "format" | "subjects" | "subjectCount"> | undefined): (string | null)[] {
  if (!cake || !isPriceRace(cake)) return [];
  return usedSubjects(cake).map((s) => sponsoredOf(bytesToHex(Uint8Array.from(s.feedId))));
}

/**
 * The accounts an opening of a race on absolute targets passes first after the listed ones, one a subject, or `undefined` for
 * any other opening; a feed off the list gives `null` (the opening is refused). `asked` are the opening's subjects as the bytes name them.
 */
export function raceOpeningAccounts(
  d: Record<string, any>,
  asked: readonly Record<string, any>[],
  cluster: Cluster | undefined,
): (string | null)[] | undefined {
  const first = asked[0];
  const absolute = d.asked.format === Format.Race && first?.source === SubjectSource.PythPrice && first.field === 0;
  if (!absolute) return undefined;
  return asked.map((s) => {
    const entry = feedsOf(cluster ?? "devnet")[s.feedIndex];
    return entry ? sponsoredOf(entry[0]) : null;
  });
}

/**
 * Whether `extra` starts with exactly `lead`, each read-only and in order: what is left of it after them is `rest`, or the
 * problem in words.
 */
export function leadingAccounts(
  extra: readonly Meta[],
  lead: readonly (string | null)[],
  words: string,
): { problem: string } | { rest: readonly Meta[] } {
  const head = extra.slice(0, lead.length);
  const ok =
    head.length === lead.length &&
    head.every((m, i) => lead[i] !== null && m.address === lead[i] && m.role === AccountRole.READONLY);
  return ok ? { rest: extra.slice(lead.length) } : { problem: words };
}

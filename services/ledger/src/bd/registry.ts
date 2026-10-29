/**
 * Purpose: the BD registry (V5-PROGRAM-SPEC 1.0 §9.1, §9.4; Sprint 32), kept in `bd.sqlite`'s team-signed record log
 *          (records.ts) and projected from it: each BD by an opaque id (`bd-<n>`, never a name, so no person's name
 *          enters the signed, chained text), its payout wallet with every change and who entered it (the record's
 *          signer: an admin enters the wallet the BD sent, never the BD itself, Ronaldo 2026-10-25), the BD that
 *          referred it, and the end of its contract; and each link from a BD to a creator's wallet, until an unlink or
 *          the BD's end (the statements end it too after two months without a delivery, bd/links.ts). Every change
 *          takes effect `REGISTRY_DELAY` after the ledger recorded it (record-rows.ts: a record's signed time may be
 *          ten minutes back, so no change can reach back to an amount a statement already counted). Names, contacts and
 *          the contract reference live outside the chain (bd/private.ts). Kinds: `bd.register`, `bd.wallet`, `bd.link`,
 *          `bd.unlink`, `bd.end`, `private.erased` and `private.consent` (a new consent after an erasure, Sprint 33's fix
 *          round), each body checked whole. `appendBdRecord` refuses a record the
 *          registry contradicts: an id used twice; a wallet, link or end for a BD unknown or ended; a record a wallet
 *          of a BD it names signed (its subject or its referrer); a creator with a live link [PROP: one BD per creator
 *          at a time]; a BD and creator linked before [PROP: an ended link does not come back, the v2 plan §5.2]; a
 *          BD's wallet that is one of its linked creators, either way (the v2 plan's rule 5); a referrer unknown, ended
 *          or itself.
 * Version: 0.2.0 (the second review: no BD a record names signs it; 0.1.0, effective times, rule 5 both ways)
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 */
import { isAddress } from "@solana/kit";
import { z } from "zod";

import { readRecords, recordOfText } from "../record-rows";
import { appendRecord, RecordRefused, type SignedRecord } from "../records";
import type { Store } from "../store";

export const BD_ID = /^bd-[1-9][0-9]{0,5}$/;
const Wallet = z.string().refine(isAddress, "a base58 address");
const BdId = z.string().regex(BD_ID, "bd-<n>");

export const BD_BODIES = {
  "bd.register": z.object({ payout_wallet: Wallet, referred_by: BdId.nullable() }).strict(),
  "bd.wallet": z.object({ payout_wallet: Wallet }).strict(),
  "bd.link": z.object({ creator: Wallet }).strict(),
  "bd.unlink": z.object({ creator: Wallet, reason: z.enum(["inactive", "contract", "request", "error"]) }).strict(),
  "bd.end": z.object({ reason: z.enum(["contract", "request", "error"]) }).strict(),
  "private.erased": z.object({}).strict(),
  "private.consent": z.object({}).strict(),
} as const;
export type BdKind = keyof typeof BD_BODIES;

export type Bd = {
  id: string;
  registeredAt: number;
  referredBy: string | null;
  /** Each payout wallet from its effective time, with who entered it. */
  wallets: { wallet: string; from: number; signer: string }[];
  endedAt: number | null;
};
export type Link = { bd: string; creator: string; from: number; endedAt: number | null; endReason: string | null };
export type BdRegistry = { bds: Map<string, Bd>; links: Link[] };

/** The registry as its log stands, each change at its effective time. */
export function bdRegistryOf(store: Store): BdRegistry {
  const reg: BdRegistry = { bds: new Map(), links: [] };
  for (const r of readRecords(store)) apply(reg, r.kind as BdKind, r.subject, r.body as never, r.effectiveAt, r.signer);
  return reg;
}

function apply(reg: BdRegistry, kind: BdKind, id: string, body: Record<string, string>, at: number, signer: string) {
  const bd = reg.bds.get(id);
  if (kind === "bd.register")
    reg.bds.set(id, {
      ...{ id, registeredAt: at, referredBy: body.referred_by ?? null },
      ...{ wallets: [{ wallet: body.payout_wallet!, from: at, signer }], endedAt: null },
    });
  else if (kind === "bd.wallet") bd!.wallets.push({ wallet: body.payout_wallet!, from: at, signer });
  else if (kind === "bd.link")
    reg.links.push({ bd: id, creator: body.creator!, from: at, endedAt: null, endReason: null });
  else if (kind === "bd.unlink") Object.assign(liveLink(reg, body.creator!)!, { endedAt: at, endReason: body.reason });
  else if (kind === "bd.end") {
    bd!.endedAt = at;
    for (const l of reg.links.filter((l) => l.bd === id && l.endedAt === null))
      Object.assign(l, { endedAt: at, endReason: "bd-end" });
  }
}

/** The creator's link with no recorded end, if any. */
export const liveLink = (reg: BdRegistry, creator: string): Link | undefined =>
  reg.links.find((l) => l.creator === creator && l.endedAt === null);

/** A BD's wallets, each from the time it first became the BD's: the counts leave its joins out from then on. */
export function ownWallets(bd: Bd): Map<string, number> {
  const out = new Map<string, number>();
  for (const w of bd.wallets) if (!out.has(w.wallet)) out.set(w.wallet, w.from);
  return out;
}

/** The payout wallet in force at `t` (the latest effective at or before it); null before the registration. */
export function walletAt(bd: Bd, t: number): string | null {
  const before = bd.wallets.filter((w) => w.from <= t);
  return before.length === 0 ? null : before[before.length - 1]!.wallet;
}

/** Why `kind` with `body`, signed by `signer`, contradicts the registry, or null. */
function contradiction(reg: BdRegistry, kind: BdKind, id: string, body: Record<string, string | null>, signer: string) {
  const bd = reg.bds.get(id);
  // Every wallet of every BD the record names (its subject, and a referrer), and the wallet it enters (the second
  // review: a BD can neither sign its own records nor one that names it as a referrer).
  const named = [id, ...(body.referred_by ? [body.referred_by] : [])];
  const own = new Set([
    ...named.flatMap((n) => reg.bds.get(n)?.wallets.map((w) => w.wallet) ?? []),
    ...(body.payout_wallet ? [body.payout_wallet] : []),
  ]);
  if (own.has(signer)) return "a BD's own wallet cannot sign a record that names it: an admin enters them";
  if (kind === "bd.register") {
    if (bd) return `${id} is already registered`;
    const by = body.referred_by;
    if (by === id) return "a BD cannot refer itself";
    if (by && (!reg.bds.has(by) || reg.bds.get(by)!.endedAt !== null)) return `the referrer ${by} is unknown or ended`;
    return null;
  }
  if (!bd) return kind === "private.erased" ? null : `${id} is not registered`;
  if (kind === "private.erased" || kind === "private.consent") return null;
  if (bd.endedAt !== null) return `${id} ended`;
  if (kind === "bd.wallet") {
    if (walletAt(bd, Number.MAX_SAFE_INTEGER) === body.payout_wallet) return "that is already the BD's payout wallet";
    if (reg.links.some((l) => l.bd === id && l.endedAt === null && l.creator === body.payout_wallet))
      return "a BD's wallet cannot be one of its linked creators";
  }
  if (kind === "bd.link") {
    const creator = body.creator!;
    if (liveLink(reg, creator)) return "the creator has a live link: unlink it first";
    if (reg.links.some((l) => l.bd === id && l.creator === creator)) return "this BD and creator were linked before";
    if (bd.wallets.some((w) => w.wallet === creator)) return "a BD cannot be linked to its own wallet";
  }
  if (kind === "bd.unlink" && liveLink(reg, body.creator!)?.bd !== id) return "no live link of this BD to that creator";
  return null;
}

/** Appends a BD registry record after its body and the registry's state are checked; returns its `seq`. */
export async function appendBdRecord(
  store: Store,
  r: SignedRecord,
  options: { authorized: (signer: string) => boolean; now: number; alongside?: () => void },
): Promise<number> {
  const record = recordOfText(r.message);
  if (record === null || record.domain !== "bd") throw new RecordRefused("not a bd record");
  const schema = (BD_BODIES as Record<string, z.ZodType>)[record.kind];
  if (!schema) throw new RecordRefused(`not a BD registry kind: ${String(record.kind).slice(0, 32)}`);
  if (!BD_ID.test(record.subject)) throw new RecordRefused("the subject is not a BD id (bd-<n>)");
  const body = schema.safeParse(record.body);
  if (!body.success) throw new RecordRefused(`the ${record.kind} body: ${body.error.issues[0]?.message}`);
  const kind = record.kind as BdKind;
  const reason = contradiction(bdRegistryOf(store), kind, record.subject, body.data as never, r.signer);
  if (reason !== null) throw new RecordRefused(reason);
  return appendRecord(store, "bd", r, options);
}

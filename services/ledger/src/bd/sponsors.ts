/**
 * Purpose: the sponsor registry (V5-PROGRAM-SPEC 1.0 §9.1: "the sponsor registry (names, logos, BD)"; §9.4: the
 *          sponsor's BD; Sprint 32), kept in `sponsors.sqlite`'s team-signed record log and projected from it: each
 *          sponsor by an opaque id (`sponsor-<n>`, never a name), the wallets it adds prizes from (one to five, each
 *          wallet one sponsor's at a time) and the BD that brought it, each version in force from its effective time
 *          (the ledger's own time of the record plus `REGISTRY_DELAY`, record-rows.ts) until the next. Kinds:
 *          `sponsor.register`, `sponsor.update` (wallets and BD replaced from then; a BD of null ends the BD's part)
 *          `private.erased` and `private.consent` (a new consent after an erasure, Sprint 33's fix round). The name and the logo live outside the chain (bd/private.ts). `appendSponsorRecord`
 *          refuses an id used twice, an update of an unknown sponsor, a wallet another sponsor holds, a BD the BD
 *          registry does not hold or that ended, and a record signed by a wallet of the BD it names (the second
 *          review).
 * Version: 0.2.0 (the second review: a BD never signs a record naming it; 0.1.0, effective times)
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 */
import { isAddress } from "@solana/kit";
import { z } from "zod";

import { readRecords, recordOfText } from "../record-rows";
import { appendRecord, RecordRefused, type SignedRecord } from "../records";
import type { Store } from "../store";
import { BD_ID, type BdRegistry } from "./registry";

export const SPONSOR_ID = /^sponsor-[1-9][0-9]{0,5}$/;
const Version = z
  .object({
    wallets: z
      .array(z.string().refine(isAddress, "a base58 address"))
      .min(1)
      .max(5)
      .refine((w) => new Set(w).size === w.length, "each wallet once"),
    bd: z.string().regex(BD_ID, "bd-<n>").nullable(),
  })
  .strict();
export const SPONSOR_BODIES = {
  "sponsor.register": Version,
  "sponsor.update": Version,
  "private.erased": z.object({}).strict(),
  "private.consent": z.object({}).strict(),
} as const;

export type SponsorVersion = { from: number; wallets: string[]; bd: string | null; signer: string };
export type SponsorRegistry = Map<string, SponsorVersion[]>;

/** Every sponsor's versions, oldest first. */
export function sponsorRegistryOf(store: Store): SponsorRegistry {
  const reg: SponsorRegistry = new Map();
  for (const r of readRecords(store)) {
    if (r.kind !== "sponsor.register" && r.kind !== "sponsor.update") continue;
    const body = r.body as { wallets: string[]; bd: string | null };
    const list = reg.get(r.subject) ?? reg.set(r.subject, []).get(r.subject)!;
    list.push({ from: r.effectiveAt, wallets: body.wallets, bd: body.bd, signer: r.signer });
  }
  return reg;
}

/** The version of `sponsor` in force at `t`, or null before its registration. */
const versionAt = (versions: readonly SponsorVersion[], t: number) =>
  versions.filter((v) => v.from <= t).at(-1) ?? null;

/** The sponsor whose version in force at `t` names `wallet`, with that version; null when none does. */
export function sponsorOfWallet(reg: SponsorRegistry, wallet: string, t: number) {
  for (const [id, versions] of reg) {
    const v = versionAt(versions, t);
    if (v?.wallets.includes(wallet)) return { id, version: v };
  }
  return null;
}

/** Appends a sponsor registry record after its body, the registry and the BD registry are checked. */
export async function appendSponsorRecord(
  store: Store,
  bds: BdRegistry,
  r: SignedRecord,
  options: { authorized: (signer: string) => boolean; now: number; alongside?: () => void },
): Promise<number> {
  const record = recordOfText(r.message);
  if (record === null || record.domain !== "sponsors") throw new RecordRefused("not a sponsors record");
  const schema = (SPONSOR_BODIES as Record<string, z.ZodType>)[record.kind];
  if (!schema) throw new RecordRefused(`not a sponsor registry kind: ${String(record.kind).slice(0, 32)}`);
  if (!SPONSOR_ID.test(record.subject)) throw new RecordRefused("the subject is not a sponsor id (sponsor-<n>)");
  const parsed = schema.safeParse(record.body);
  if (!parsed.success) throw new RecordRefused(`the ${record.kind} body: ${parsed.error.issues[0]?.message}`);
  const reg = sponsorRegistryOf(store);
  if (record.kind === "private.consent" && !reg.has(record.subject))
    throw new RecordRefused(`${record.subject} is not registered`);
  if (record.kind !== "private.erased" && record.kind !== "private.consent") {
    const body = parsed.data as { wallets: string[]; bd: string | null };
    const known = reg.has(record.subject);
    if (record.kind === "sponsor.register" && known) throw new RecordRefused(`${record.subject} is already registered`);
    if (record.kind === "sponsor.update" && !known) throw new RecordRefused(`${record.subject} is not registered`);
    for (const w of body.wallets) {
      const holder = sponsorOfWallet(reg, w, Number.MAX_SAFE_INTEGER);
      if (holder !== null && holder.id !== record.subject) throw new RecordRefused(`${w} is ${holder.id}'s wallet`);
    }
    const bd = body.bd === null ? null : bds.bds.get(body.bd);
    if (body.bd !== null && (!bd || bd.endedAt !== null)) throw new RecordRefused(`${body.bd} is unknown or ended`);
    if (bd?.wallets.some((w) => w.wallet === r.signer))
      throw new RecordRefused("a BD's own wallet cannot sign a record that names it: an admin enters it");
  }
  return appendRecord(store, "sponsors", r, options);
}

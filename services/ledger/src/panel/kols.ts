/**
 * Purpose: the whitelist of partner KOLs (V5-PROGRAM-SPEC 1.0.5 §5.2: "only partner KOLs, on a whitelist the admins
 *          keep in the admin panel's KOLs page"; Sprint 33), kept in `levain.sqlite`'s team-signed record log
 *          (records.ts) and projected from it: each KOL by an opaque id (`kol-<n>`, never a name, so no person's name
 *          enters the signed, chained text), its wallet, who added it and when, and its removal with the reason. Kinds:
 *          `kol.add` (the wallet), `kol.remove` (the reason), `private.erased` and `private.consent`, each body checked whole. A removal
 *          ends the whitelist entry; the on-chain record is then zeroed and closed once it expires, which the panel
 *          prepares (§5.2), so the list never moves credits by itself. `appendKolRecord` refuses an id used twice, a
 *          wallet already on the list, a removal of an unknown or removed KOL, and a record signed by the KOL's own
 *          wallet. The display name lives outside the chain (bd/private.ts). Changes take effect `REGISTRY_DELAY` after
 *          the ledger recorded them (record-rows.ts), as the other registries'. Reads and checked appends only.
 * Version: 0.1.0
 * Sprint:  33 (the team panel for v5)
 */
import { isAddress } from "@solana/kit";
import { z } from "zod";

import { readRecords, recordOfText } from "../record-rows";
import { appendRecord, RecordRefused, type SignedRecord } from "../records";
import type { Store } from "../store";

export const KOL_ID = /^kol-[1-9][0-9]{0,5}$/;

export const KOL_BODIES = {
  "kol.add": z.object({ wallet: z.string().refine(isAddress, "a base58 address") }).strict(),
  "kol.remove": z.object({ reason: z.enum(["contract", "request", "error"]) }).strict(),
  "private.erased": z.object({}).strict(),
  "private.consent": z.object({}).strict(),
} as const;

export type Kol = {
  id: string;
  wallet: string;
  addedAt: number;
  addedBy: string;
  removedAt: number | null;
  removedBy: string | null;
  reason: string | null;
};

/** Every KOL the log names, in the order they were added, each change at its effective time. */
export function kolsOf(store: Store): Kol[] {
  const kols = new Map<string, Kol>();
  for (const r of readRecords(store)) {
    const body = (r.body ?? {}) as { wallet?: string; reason?: string };
    if (r.kind === "kol.add")
      kols.set(r.subject, {
        ...{ id: r.subject, wallet: body.wallet!, addedAt: r.effectiveAt, addedBy: r.signer },
        ...{ removedAt: null, removedBy: null, reason: null },
      });
    else if (r.kind === "kol.remove")
      Object.assign(kols.get(r.subject)!, { removedAt: r.effectiveAt, removedBy: r.signer, reason: body.reason });
  }
  return [...kols.values()];
}

/** The KOL entry on the list now for `wallet` (added and not removed), if any. */
export const liveKol = (kols: readonly Kol[], wallet: string): Kol | undefined =>
  kols.find((k) => k.wallet === wallet && k.removedAt === null);

/** Appends a whitelist record after its body and the list's state are checked; returns its `seq`. */
export async function appendKolRecord(
  store: Store,
  r: SignedRecord,
  options: { authorized: (signer: string) => boolean; now: number; alongside?: () => void },
): Promise<number> {
  const record = recordOfText(r.message);
  if (record === null || record.domain !== "levain") throw new RecordRefused("not a levain record");
  const schema = (KOL_BODIES as Record<string, z.ZodType>)[record.kind];
  if (!schema) throw new RecordRefused(`not a KOL whitelist kind: ${String(record.kind).slice(0, 32)}`);
  if (!KOL_ID.test(record.subject)) throw new RecordRefused("the subject is not a KOL id (kol-<n>)");
  const parsed = schema.safeParse(record.body);
  if (!parsed.success) throw new RecordRefused(`the ${record.kind} body: ${parsed.error.issues[0]?.message}`);
  const kols = kolsOf(store);
  const known = kols.find((k) => k.id === record.subject);
  if (known?.wallet === r.signer) throw new RecordRefused("a KOL's own wallet cannot sign a record that names it");
  if (record.kind === "kol.add") {
    const wallet = (parsed.data as { wallet: string }).wallet;
    if (known) throw new RecordRefused(`${record.subject} is already on the list`);
    if (wallet === r.signer) throw new RecordRefused("a KOL's own wallet cannot sign a record that names it");
    if (liveKol(kols, wallet)) throw new RecordRefused("that wallet is already on the list");
  } else if (record.kind === "kol.remove" && (!known || known.removedAt !== null))
    throw new RecordRefused(`${record.subject} is not on the list`);
  else if ((record.kind === "private.erased" || record.kind === "private.consent") && !known)
    throw new RecordRefused(`${record.subject} is not registered`);
  return appendRecord(store, "levain", r, options);
}

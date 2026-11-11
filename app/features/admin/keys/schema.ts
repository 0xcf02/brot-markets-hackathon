/**
 * Purpose: the ledger's answer to the panel's key list (Sprint 38; services/ledger/src/keys/usage.ts `listKeys`),
 *          checked before the page uses it (ops/private.ts): the signed-in wallet's role, the UTC day, and each key with
 *          its holder, status, quota, use today and over 7 days, who issued and revoked it (operator ids) and what
 *          replaced it; the label and contact only for a record signer (null for anyone else, and once erased).
 * Version: 0.1.0
 * Sprint:  38 (the open API with keys, built switched off)
 */
import { z } from "zod";

export const KeyViewSchema = z.object({
  key_id: z.string().regex(/^[0-9a-f]{12}$/),
  holder_id: z.string(),
  label: z.string().nullable(),
  contact: z.string().nullable(),
  erased: z.boolean(),
  quota_daily: z.number().int(),
  status: z.enum(["active", "revoked"]),
  issued_at: z.number().int(),
  issued_by: z.string(),
  revoked_at: z.number().int().nullable(),
  revoked_by: z.string().nullable(),
  replaced_by: z.string().nullable(),
  used_today: z.number().int(),
  used_7_days: z.number().int(),
});
export const KeysListSchema = z.object({
  role: z.enum(["signer", "viewer"]),
  day: z.string(),
  keys: z.array(KeyViewSchema),
});
export type KeyView = z.infer<typeof KeyViewSchema>;
export type KeysList = z.infer<typeof KeysListSchema>;

/** Whether another key of `k`'s holder is still active: then its label and contact may not be erased (the fix round). */
export const otherActive = (
  keys: readonly Pick<KeyView, "key_id" | "holder_id" | "status">[],
  k: Pick<KeyView, "key_id" | "holder_id">,
) => keys.some((o) => o.holder_id === k.holder_id && o.status === "active" && o.key_id !== k.key_id);

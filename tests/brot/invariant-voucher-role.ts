/**
 * Purpose: the randomized test's voucher authority rotated out and back (V5-PROGRAM-SPEC 1.0.5 section 5.8, Sprint 26):
 *          the admin names a spare key the voucher authority and, the next time, the bank again. While the bank holds
 *          no role, its loads are refused (`NotVoucherAuthority`) and an expired voucher it loaded goes to the fee vault
 *          when reclaimed, never back to it (Ronaldo, 2026-10-26: a key rotated out after a leak gets nothing back).
 * Version: 0.0.1
 * Sprint:  26 (the reclaim's destination, carried over from Sprint 27's review)
 */
import type { KeyPairSigner } from "@solana/kit";

import type { Harness, Plan } from "./invariant-harness";
import * as I from "./instructions";
import { fundedWallet } from "./setup";

type Role = { bankHolds: boolean; spare: KeyPairSigner | null };
const ROLES = new WeakMap<Harness, Role>();
const roleOf = (h: Harness): Role => {
  const known = ROLES.get(h) ?? { bankHolds: true, spare: null };
  ROLES.set(h, known);
  return known;
};

/** Whether the bank, which loads every voucher of the run, is still the config's voucher authority. */
export const bankHoldsRole = (h: Harness) => roleOf(h).bankHolds;

/** `admin_set_roles` with the voucher authority moved to the spare key, or back to the bank; the other roles kept. */
export async function planVoucherRole(h: Harness): Promise<Plan> {
  const role = roleOf(h);
  role.spare ??= await fundedWallet(h.w, 1n);
  const next = role.bankHolds ? role.spare.address : h.bank.address;
  const roles = { credits_authority: h.authority.address, house_opener: h.opener.address, voucher_authority: next };
  return {
    ixs: [await I.setRolesIx(h.admin, roles)],
    label: role.bankHolds ? "voucherRole-out" : "voucherRole-back",
    deltas: new Map(),
    events: ["ConfigChanged"],
    apply: () => {
      role.bankHolds = !role.bankHolds;
    },
  };
}

/**
 * Purpose: the randomized test's Levain credits (V5-PROGRAM-SPEC section 5.2; Sprint 25): the house opener, the
 *          credits authority and three KOLs the admin names; `credits_set` by the authority, the admin, a team key or a
 *          stranger, under or above the ceiling, on the revision it read or a stale one; `credits_close`, its rent to
 *          the payer the record stores or to another wallet; and I18 with I14′ for the records after every operation:
 *          each record is the model's (balances, level, expiry, revision, granter, rent payer), holds exactly its rent,
 *          and a closed one is gone. A credit opening consumes its credit in invariant-free.ts. Since Sprint 27 the
 *          roles name the bank the voucher authority too, with a three days' validity (invariant-vouchers.ts).
 * Version: 0.1.1 (Sprint 27: the voucher authority and its validity)
 * Sprint:  25 (house campaigns and Levain credits); 27
 */
import { type Address, type KeyPairSigner } from "@solana/kit";

import type { BrotErrorName } from "./errors";
import { DEFAULT_LIMITS } from "./flows";
import type { Harness, Plan, Rng } from "./invariant-harness";
import * as I from "./instructions";
import * as I25 from "./instructions-25";
import { decode } from "./layouts";
import * as P from "./program";
import { balance, expectOk, fundedWallet, now, send, type World } from "./setup";
import { OPENING_CREDITS } from "./structs-v5";

/** A KOL's record as the model holds it (`OpeningCredits`). */
export type ModelCredits = {
  loaf: number;
  batch: number;
  bakery: number;
  level: number;
  expiresAt: bigint;
  revision: number;
  setBy: string;
  rentPayer: string;
};

/** The house's share, set apart from every tier's (100, 120, 150), so the run tells which rate a campaign copied. */
export const HOUSE_SHARE_BPS = 130n;
/** Each tier's ceiling (`credits_max`, Level 3's package: spec 1.0 section 3.2). */
const CEILING = [15, 10, 5] as const;
const DAY = 86_400n;

/** Who signs a grant or a close: the two the program accepts, then a team key and a stranger, which it refuses. */
type Who = "authority" | "admin" | "team" | "stranger";
export type CreditsOp =
  | {
      k: "creditsSet";
      who: Who;
      kol: number;
      balances: [number, number, number];
      level: number;
      days: number;
      stale: boolean;
    }
  | { k: "creditsClose"; who: Who; kol: number; stored: boolean };

/** The roles the admin names (`admin_set_roles`), three KOLs with no record, and the house's own share. */
/** The voucher validity the harness sets: three days, so a run spends some vouchers and reclaims others. */
export const HARNESS_VOUCHER_VALIDITY = 3n * 86_400n;

export async function harnessRoles(w: World, admin: KeyPairSigner, voucherAuthority: Address) {
  const [opener, authority] = [await fundedWallet(w, 1_000n), await fundedWallet(w, 10n)];
  const kols = await Promise.all([1, 2, 3].map(() => fundedWallet(w, 1_000n)));
  const roles = {
    credits_authority: authority.address,
    house_opener: opener.address,
    voucher_authority: voucherAuthority,
  };
  expectOk(await send(w, [await I.setRolesIx(admin, roles)]));
  const voucher_validity_secs = Number(HARNESS_VOUCHER_VALIDITY);
  const limits = { ...DEFAULT_LIMITS, house_share_bps: Number(HOUSE_SHARE_BPS), voucher_validity_secs };
  expectOk(await send(w, [await I.setLimitsIx(admin, limits)]));
  const creditsAt = new Map<string, Address>();
  for (const kol of kols) creditsAt.set(kol.address, await P.creditsPda(kol.address));
  return { opener, authority, kols, credits: new Map<string, ModelCredits>(), creditsAt };
}

const signerOf = (h: Harness, who: Who) =>
  who === "authority" ? h.authority : who === "admin" ? h.admin : who === "team" ? h.team[0] : h.bakers[1];
const allowed = (who: Who) => who === "authority" || who === "admin";

/** `credits_set`, in the program's order: the signer's role, the ceiling, the revision; the first grant pays the rent. */
export async function planCreditsSet(h: Harness, op: Extract<CreditsOp, { k: "creditsSet" }>): Promise<Plan> {
  const signer = signerOf(h, op.who);
  const kol = h.kols[op.kol].address;
  const record = h.creditsAt.get(kol) as Address;
  const held = h.credits.get(kol);
  const current = held?.revision ?? 0;
  const expectedRevision = op.stale ? current + 1 : current;
  const [loaf, batch, bakery] = op.balances;
  const expiresAt = now(h.w.client) + BigInt(op.days) * DAY;
  const grant = { creator: kol, loaf, batch, bakery, level: op.level, expiresAt, expectedRevision };
  const error: BrotErrorName | undefined = !allowed(op.who)
    ? "NotCreditsAuthority"
    : op.balances.some((b, i) => b > CEILING[i])
      ? "CreditsAboveCeiling"
      : expectedRevision !== current
        ? "CreditsRevisionMismatch"
        : undefined;
  // The first grant creates the record: its signer pays the rent and is stored as the payer (I14′).
  const rent = held ? 0n : h.rent.credits;
  return {
    ixs: [await I25.creditsSetIx(signer, grant)],
    error,
    deltas: new Map<string, bigint>([
      [signer.address, -rent],
      [record, rent],
    ]),
    label: held ? undefined : "creditsSet-new",
    events: ["CreditsSet"],
    apply: () => {
      const rentPayer = held?.rentPayer ?? signer.address;
      h.credits.set(kol, {
        ...{ loaf, batch, bakery, level: op.level, expiresAt },
        revision: current + 1,
        rentPayer,
        setBy: signer.address,
      });
    },
  };
}

/**
 * `credits_close`, in the program's order: the signer's role, a record there (`WrongOwner` otherwise), its stored
 * rent payer in the slot, then empty or expired; every lamport of it goes to that payer.
 */
export async function planCreditsClose(h: Harness, op: Extract<CreditsOp, { k: "creditsClose" }>): Promise<Plan> {
  const signer = signerOf(h, op.who);
  const kol = h.kols[op.kol].address;
  const record = h.creditsAt.get(kol) as Address;
  const held = h.credits.get(kol);
  // The stored payer, or the KOL itself in its slot (`RentPayerNotStored`).
  const payer = op.stored && held ? held.rentPayer : kol;
  const lamports = balance(h.w, record);
  const expired = held !== undefined && now(h.w.client) > held.expiresAt;
  const empty = held !== undefined && held.loaf + held.batch + held.bakery === 0;
  const error: BrotErrorName | undefined = !allowed(op.who)
    ? "NotCreditsAuthority"
    : !held
      ? "WrongOwner"
      : payer !== held.rentPayer
        ? "RentPayerNotStored"
        : !empty && !expired
          ? "CreditsNotClosable"
          : undefined;
  return {
    ixs: [await I25.creditsCloseIx(signer, kol, payer as Address)],
    error,
    deltas: new Map<string, bigint>([
      [record, -lamports],
      [payer, lamports],
    ]),
    label: expired ? "creditsClose-expired" : undefined,
    events: ["CreditsClosed"],
    apply: () => {
      h.credits.delete(kol);
    },
  };
}

/**
 * A grant or a close on one KOL: mostly by the authority or the admin; one grant in eight zeroes the record, and a
 * zeroed record is mostly closed next, as removing a KOL from the whitelist does (Sprint 25 notes). `u` is the draw's
 * own roll within its band, uniform: the close-or-grant choice does not hang on the generator's next value.
 */
export function drawCreditsOp(h: Harness, r: Rng, u: number): CreditsOp {
  const who = r.pick([
    "authority",
    "authority",
    "authority",
    "authority",
    "admin",
    "admin",
    "team",
    "stranger",
  ] as const);
  const zeroed = h.kols
    .map((_, i) => i)
    .filter((i) => {
      const held = h.credits.get(h.kols[i].address);
      return held !== undefined && held.loaf + held.batch + held.bakery === 0;
    });
  if (zeroed.length > 0 && u < 0.6) return { k: "creditsClose", who, kol: r.pick(zeroed), stored: u < 0.55 };
  const kol = r.int(0, h.kols.length - 1);
  if (u >= 0.75) return { k: "creditsClose", who, kol, stored: u < 0.95 };
  const roll = r.next();
  const balances: [number, number, number] = roll < 0.125 ? [0, 0, 0] : [r.int(1, 15), r.int(0, 3), r.int(0, 2)];
  // One grant in ten goes one above a tier's ceiling (`CreditsAboveCeiling`), one in eight names a stale revision.
  if (roll >= 0.125 && roll < 0.225) {
    const tier = r.int(0, 2);
    balances[tier] = CEILING[tier] + 1;
  }
  const stale = roll >= 0.225 && roll < 0.35;
  return { k: "creditsSet", who, kol, balances, level: r.int(1, 3), days: r.pick([1, 3, 10, 30, 60]), stale };
}

/** I18 and I14′ for the records (see the module note), after every operation. */
export function checkCredits(h: Harness) {
  for (const kol of h.kols) {
    const account = h.w.client.svm.getAccount(h.creditsAt.get(kol.address) as Address);
    const held = h.credits.get(kol.address);
    if (!held) {
      if (account.exists && account.lamports > 0n) throw new Error(`I14′: ${kol.address}'s record outlived its close`);
      continue;
    }
    if (!account.exists || account.programAddress !== P.PROGRAM_ID)
      throw new Error(`I18: ${kol.address} has no record`);
    if (account.lamports !== h.rent.credits)
      throw new Error(`I14′: ${kol.address}'s record holds ${account.lamports}, its rent is ${h.rent.credits}`);
    const d = decode(OPENING_CREDITS, account.data);
    const want: Record<string, unknown> = {
      ...{ creator: kol.address, loaf: held.loaf, batch: held.batch, bakery: held.bakery, level: held.level },
      ...{ expires_at: held.expiresAt, revision: held.revision, set_by: held.setBy, rent_payer: held.rentPayer },
    };
    for (const [name, value] of Object.entries(want))
      if (d[name] !== value) throw new Error(`I18: ${kol.address}'s ${name} is ${d[name]}, the model ${value}`);
  }
}

/**
 * Purpose: the randomized test's vouchers (V5-PROGRAM-SPEC 1.0.4 section 5.8, Sprint 27): a voucher loaded by the
 *          voucher authority (the bank) and spent by its baker in one transaction, and the three steps apart (a load,
 *          by the authority or by a key without the role; a spend; a reclaim by anyone), each with its expected
 *          refusal and balance changes in the program's order (join_core.rs, then join_with_voucher.rs). The model
 *          holds each voucher's state, so I20's first half holds: a voucher is spent once or reclaimed once, and a
 *          second try finds it closed (`WrongOwner`). The join's USD value is checked as every join's
 *          (invariant-seeders.ts `usdOf`).
 * Version: 0.1.1 (Sprint 26: the bank's loads refused while it holds no role, and its expired vouchers then
 *          reclaimed to the fee vault, ./invariant-voucher-role.ts)
 * Sprint:  27 (seeders, USD at entry and vouchers); 26
 */
import type { Address } from "@solana/kit";

import { HARNESS_VOUCHER_VALIDITY } from "./invariant-credits";
import { clock, expectFields, refreshBase, type Harness, type Plan } from "./invariant-harness";
import { sumOf, type ModelCampaign } from "./invariant-model";
import { joinRefusal, usdOf } from "./invariant-seeders";
import { turboFor } from "./invariant-turbo";
import * as I27 from "./instructions-27";
import type { BrotErrorName } from "./errors";
import { bankHoldsRole, planVoucherRole } from "./invariant-voucher-role";
import * as P from "./program";
import { rentFor } from "./setup";

const VOUCHER_LEN = 96;

export type ModelVoucher = {
  baker: number;
  nonce: bigint;
  address: Address;
  lamports: bigint;
  expiresAt: bigint;
  state: "live" | "spent" | "reclaimed";
};
export type VoucherOp =
  | { k: "voucherJoin"; c: number; baker: number; side: 0 | 1; amount: bigint }
  | { k: "voucherLoad"; baker: number; amount: bigint; who: "authority" | "stranger" }
  | { k: "voucherSpend"; c: number; v: number; side: 0 | 1 }
  | { k: "voucherReclaim"; v: number }
  | { k: "voucherRole" };
export const VOUCHER_KINDS = new Set(["voucherJoin", "voucherLoad", "voucherSpend", "voucherReclaim", "voucherRole"]);

/** Every voucher the run loaded, in load order, kept beside the harness. */
const VOUCHERS = new WeakMap<Harness, ModelVoucher[]>();
export function vouchersOf(h: Harness): ModelVoucher[] {
  const known = VOUCHERS.get(h) ?? [];
  VOUCHERS.set(h, known);
  return known;
}

const rentOf = (h: Harness) => rentFor(h.w, VOUCHER_LEN);

export function planVoucher(h: Harness, op: VoucherOp): Promise<Plan> {
  if (op.k === "voucherJoin") return planVoucherJoin(h, op);
  if (op.k === "voucherLoad") return planLoad(h, op);
  if (op.k === "voucherSpend") return planSpend(h, op);
  if (op.k === "voucherRole") return planVoucherRole(h);
  return planReclaim(h, op);
}

/** The join a spend makes: its terms, its Join's address, the baker's rents and the model's step on success. */
async function spendOf(h: Harness, c: ModelCampaign, i: number, baker: number, side: 0 | 1, nonce: bigint, turbo = 0n) {
  const signer = h.bakers[baker];
  const { campaign } = h.addrs[i];
  const mine = c.joins.filter((j) => j.baker === signer.address);
  const terms = { side, nonce, loader: h.bank.address, expectedEntryTotal: sumOf(mine), joinIndex: mine.length };
  const turboTerms = { ...terms, maxTurboLamports: turbo };
  const ix = await I27.joinWithVoucherIx(signer, campaign, P.BTC_USD_ACCOUNT, turboTerms);
  const address = await P.joinPda(campaign, signer.address, mine.length);
  const rents = (mine.length === 0 ? h.rent.entry : 0n) + h.rent.join;
  return { ix, address, rents, signer };
}

/** A voucher of `amount` loaded by the bank and spent by the baker, in one transaction (the load reverts with it). */
async function planVoucherJoin(h: Harness, op: Extract<VoucherOp, { k: "voucherJoin" }>): Promise<Plan> {
  const c = h.camps[op.c];
  const t = clock(h);
  refreshBase(h.w);
  const nonce = BigInt(h.trace.length);
  const load = await I27.voucherLoadIx(h.bank, h.bakers[op.baker].address, op.amount, nonce);
  // Sprint 28: a third of the voucher joins add the Turbo, from the baker's own SOL, read from the drawn amount.
  const { turbo } = turboFor(op.amount, false);
  const spend = await spendOf(h, c, op.c, op.baker, op.side, nonce, turbo);
  const usd = usdOf(h, op.amount, P.JOIN_FLAG.Voucher | (turbo > 0n ? P.JOIN_FLAG.Turbo : 0));
  return {
    ixs: [load, spend.ix],
    // The load runs first: the bank rotated out of the role is refused before the spend is read (Sprint 26).
    error: bankHoldsRole(h) ? joinRefusal(h, c, t) : "NotVoucherAuthority",
    label: usd.price ? `voucherJoin-${usd.price}` : turbo > 0n ? "voucherJoin-turbo" : undefined,
    // The bank funds the voucher and gets its rent back in the same transaction; the baker pays its rents and Turbo.
    deltas: new Map<string, bigint>([
      [h.addrs[op.c].vault, op.amount + turbo],
      [h.bank.address, -op.amount],
      [spend.signer.address, -(spend.rents + turbo)],
    ]),
    events: ["VoucherLoaded", "VoucherUsed"],
    verify: ([, used]) => {
      expectFields(used, { baker: [spend.signer.address], amount: [op.amount], nonce: [nonce], turbo_amount: [turbo] });
      usd.verify(used);
    },
    apply: () => {
      c.seq += 1n;
      const join = { baker: spend.signer.address, side: op.side, amount: op.amount, at: t, address: spend.address };
      c.joins.push({ ...join, voucher: true, usd: usd.stored, ...(turbo > 0n ? { turbo } : {}) });
    },
  };
}

/** A voucher loaded and kept: by the bank, or refused for a key without the role (a baker). */
async function planLoad(h: Harness, op: Extract<VoucherOp, { k: "voucherLoad" }>): Promise<Plan> {
  const baker = h.bakers[op.baker].address;
  const nonce = BigInt(h.trace.length);
  const address = await P.voucherPda(baker, nonce);
  const signer = op.who === "authority" ? h.bank : h.bakers[(op.baker + 1) % h.bakers.length];
  const cost = op.amount + rentOf(h);
  const expiresAt = clock(h) + HARNESS_VOUCHER_VALIDITY;
  // The program's order (voucher_load.rs): the role, then a voucher that holds something.
  const error: BrotErrorName | undefined =
    op.who !== "authority" || !bankHoldsRole(h)
      ? "NotVoucherAuthority"
      : op.amount === 0n
        ? "VoucherBelowMinEntry"
        : undefined;
  return {
    ixs: [await I27.voucherLoadIx(signer, baker, op.amount, nonce)],
    error,
    deltas: new Map<string, bigint>([
      [signer.address, -cost],
      [address, cost],
    ]),
    events: ["VoucherLoaded"],
    verify: ([loaded]) => expectFields(loaded, { expires_at: [expiresAt, "expiresAt"], lamports: [op.amount] }),
    apply: () => {
      vouchersOf(h).push({ baker: op.baker, nonce, address, lamports: op.amount, expiresAt, state: "live" });
    },
  };
}

/** A kept voucher spent: refused once it expired, and closed (`WrongOwner`) once spent or reclaimed. */
async function planSpend(h: Harness, op: Extract<VoucherOp, { k: "voucherSpend" }>): Promise<Plan> {
  const v = vouchersOf(h)[op.v];
  const c = h.camps[op.c];
  const t = clock(h);
  refreshBase(h.w);
  const spend = await spendOf(h, c, op.c, v.baker, op.side, v.nonce);
  const usd = usdOf(h, v.lamports, P.JOIN_FLAG.Voucher);
  // After the join's own rules (join_core.rs): the voucher read (closed: `WrongOwner`), then its expiry.
  const error =
    joinRefusal(h, c, t) ?? (v.state !== "live" ? "WrongOwner" : t >= v.expiresAt ? "VoucherExpired" : undefined);
  return {
    ixs: [spend.ix],
    error,
    label: usd.price ? `voucherSpend-${usd.price}` : undefined,
    // Every lamport the voucher holds beyond its principal (its rent) goes back to its loader.
    deltas: new Map<string, bigint>([
      [h.addrs[op.c].vault, v.lamports],
      [v.address, -(v.lamports + rentOf(h))],
      [h.bank.address, rentOf(h)],
      [spend.signer.address, -spend.rents],
    ]),
    events: ["VoucherUsed"],
    verify: ([used]) => usd.verify(used),
    apply: () => {
      v.state = "spent";
      c.seq += 1n;
      const join = { baker: spend.signer.address, side: op.side, amount: v.lamports, at: t, address: spend.address };
      c.joins.push({ ...join, voucher: true, usd: usd.stored });
    },
  };
}

/** A voucher reclaimed by anyone: refused before it expires; from then on, all it holds back to its loader while the
 * loader still holds the role, to the fee vault otherwise (spec 1.0.5 section 5.8, Sprint 26). */
async function planReclaim(h: Harness, op: Extract<VoucherOp, { k: "voucherReclaim" }>): Promise<Plan> {
  const v = vouchersOf(h)[op.v];
  const held = v.lamports + rentOf(h);
  const to = bankHoldsRole(h) ? h.bank.address : h.feeVault;
  const error: BrotErrorName | undefined =
    v.state !== "live" ? "WrongOwner" : clock(h) < v.expiresAt ? "VoucherNotExpired" : undefined;
  return {
    ixs: [await I27.voucherReclaimIx(v.address, h.bank.address)],
    error,
    label: bankHoldsRole(h) ? undefined : "voucherReclaim-fee",
    deltas: new Map<string, bigint>([
      [v.address, -held],
      [to, held],
    ]),
    events: ["VoucherReclaimed"],
    apply: () => {
      v.state = "reclaimed";
      if (to === h.feeVault) h.feeVaultModel += held;
    },
  };
}

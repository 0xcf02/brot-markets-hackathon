/**
 * Purpose: the v5 pass's money checks (Sprint 36 lane s36b), each written to `money.jsonl` with its numbers, a
 *          difference of one lamport a failure: (1) an act's debit, from the landed transaction's meta, against what the
 *          SDK says it costs (an opening's charge, an entry and its Turbo `turboSurcharge`), plus each account it created
 *          at exactly its rent and the network fee; (2) a campaign's vault against its books (I1: rent, the pools, the
 *          Turbo, the prize, the opening fee, the sponsors' parts, less what was paid out); (3) after the settlement,
 *          each wallet's change against what the SDK's math said it was owed when the campaign was finalized
 *          (`entryOwed`, `turboOwed`, `creatorShareStatus`, `prizeReturnOf`), with every rent back.
 * Version: 0.1.0
 * Sprint:  36 (pre-beta verification), lane s36b
 */
import { appendFileSync } from "node:fs";
import { join } from "node:path";

import type { Address } from "@solana/kit";
import {
  creatorShareStatus,
  Currency,
  decodeCampaign,
  decodeEntry,
  decodeJoin,
  decodePrizeSponsor,
  entryOwed,
  PROGRAM_ID,
  prizeReturnOf,
  turboOwed,
  vaultAddress,
  type Campaign,
} from "@brot/sdk/read";

import { programAccounts } from "../../scripts/surfpool/switches-ledger";
import { account, balance, rentFor } from "../../scripts/validator/rpc";
import { DIR, rpc, world } from "./kit";

export type Check = { campaign?: string; what: string; want: bigint; got: bigint };
export function money(c: Check): boolean {
  const ok = c.want === c.got;
  const line = { mode: world.mode, ...c, want: String(c.want), got: String(c.got), ok, diff: String(c.got - c.want) };
  appendFileSync(join(DIR, "money.jsonl"), `${JSON.stringify(line)}\n`);
  return ok;
}

export const readCampaign = async (at: string): Promise<Campaign | null> => {
  const found = await account(rpc, at);
  return found ? decodeCampaign(found) : null;
};

/** I1: the vault minus its rent equals the books. */
export async function vaultBooks(at: string, label: string): Promise<boolean> {
  const c = (await readCampaign(at))!;
  const vault = await balance(rpc, await vaultAddress(at as Address));
  const books =
    c.poolYes +
    c.poolNo +
    c.turboYes +
    c.turboNo +
    c.prizeLamports +
    c.openingFeeLamports +
    c.sponsorPrizeLamports +
    c.sponsorBrotLamports -
    c.paidOutTotal;
  return money({
    campaign: at,
    what: `${label}: vault − rent = books (I1)`,
    want: books,
    got: vault - (await rentFor(rpc, 0)),
  });
}

/**
 * The rents of the accounts `created` (lamports from 0), each its size's rent-exempt minimum; an account with data must
 * hold exactly that (a data-less vault also holds the money moved in, which `vaultBooks` checks). Returns their sum.
 */
export async function rentsOf(created: { address: string; lamports: bigint }[], label: string): Promise<bigint> {
  let sum = 0n;
  for (const a of created) {
    const size = (await account(rpc, a.address))?.data.length ?? 0;
    const rent = await rentFor(rpc, size);
    if (size > 0) money({ what: `${label}: ${a.address} holds its rent (${size} B)`, want: rent, got: a.lamports });
    sum += rent;
  }
  return sum;
}

type Owed = Map<string, bigint>;
/** What each wallet is owed by the settlement of the finalized `campaigns` (scripts/surfpool/switches-check.ts's rule). */
export async function owedBy(campaigns: string[]): Promise<Owed> {
  const owned = await programAccounts({ rpc } as never);
  const raw = (data: Uint8Array) => ({ owner: PROGRAM_ID, data });
  const owed: Owed = new Map();
  const add = (who: string, n: bigint) => owed.set(who, (owed.get(who) ?? 0n) + n);
  const lamportsOf = new Map(owned.map((a) => [a.address as string, a.lamports]));
  const vaultRent = await rentFor(rpc, 0);
  const set = new Set(campaigns);
  const joins = owned
    .filter((a) => a.tag === "join")
    .map((a) => ({ ...decodeJoin(raw(a.data)), lamports: a.lamports }));
  for (const a of owned.filter((a) => a.tag === "entry")) {
    const e = decodeEntry(raw(a.data));
    if (!set.has(e.campaign)) continue;
    const c = decodeCampaign((await account(rpc, e.campaign))!);
    const rents =
      a.lamports +
      joins.filter((j) => j.campaign === e.campaign && j.baker === e.baker).reduce((s, j) => s + j.lamports, 0n);
    add(e.baker, rents + (c.currency === Currency.Usdc ? 0n : entryOwed(c, e).amount + turboOwed(c, e)));
  }
  for (const at of campaigns) {
    const c = (await readCampaign(at))!;
    const share = creatorShareStatus(c);
    const prize = prizeReturnOf(c);
    if (c.currency !== Currency.Usdc)
      add(c.creator, (share.status === "due" ? share.amount : 0n) + prize.prize + prize.openingFee);
    add(c.rentPayer, (lamportsOf.get(at) ?? 0n) + vaultRent + (lamportsOf.get(c.question) ?? 0n));
  }
  for (const a of owned.filter((a) => a.tag === "prizeSponsor")) {
    const p = decodePrizeSponsor(raw(a.data));
    if (set.has(p.campaign)) add(p.sponsor, a.lamports);
  }
  return owed;
}

export async function balances(wallets: string[]) {
  return new Map(await Promise.all(wallets.map(async (w) => [w, await balance(rpc, w)] as const)));
}

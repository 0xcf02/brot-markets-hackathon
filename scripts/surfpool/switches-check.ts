/**
 * Purpose: each party's money in the switches rehearsal, against the SDK's own math (Sprint 37 lane s37c's fix round,
 *          red team 6): read once every campaign is finalized and before the keeper pays anything, the lamports and
 *          USDC units each wallet is owed: a baker its entry's payout (`entryOwed`) and Turbo (`turboOwed`), in the
 *          campaign's currency, with its Entry's and Join accounts' rents in SOL; the creator (with its co-creator, as one
 *          pair) the creator share (`creatorShareStatus`, none for a house campaign) and the prize return
 *          (`prizeReturnOf`), and the rent payer the campaign's, vault's, question marker's and token vault's rents; a
 *          sponsor its prize record's rent; a voucher's loader the voucher's lamports back at its reclaim. After the keeper settled everything, each wallet's
 *          change must be exactly that.
 * Version: 0.1.0
 * Sprint:  37 (V1 switch-on), lane s37c
 */
import type { Address } from "@solana/kit";

import {
  creatorShareStatus,
  Currency,
  decodeCampaign,
  type Campaign,
  decodeEntry,
  decodeJoin,
  decodePrizeSponsor,
  decodeVoucher,
  entryOwed,
  Origin,
  PROGRAM_ID,
  prizeReturnOf,
  turboOwed,
  vaultTokenAddress,
} from "@brot/sdk/read";
import { ataAddress } from "@brot/sdk/tx";

import { account, balance } from "../validator/rpc";
import type { Made } from "./switches-acts";
import { programAccounts, walletsOf } from "./switches-ledger";
import { check, type SwitchWorld } from "./switches-world";
import { units } from "./usdc-world";

const ZERO = "11111111111111111111111111111111";
type Owed = { sol: bigint; usdc: bigint };
export type Expected = { owed: Map<string, Owed>; pairs: [Address, Address][]; before: Map<string, Owed> };

const raw = (data: Uint8Array) => ({ owner: PROGRAM_ID, data });

/** What every wallet is owed by the settlement to come, and what each holds now (module documentation). */
export async function expectedPayouts(
  w: SwitchWorld,
  made: Made,
  /** A campaign's fields as the run itself recomputed them (questions/expect.ts), laid over what the program stored. */
  override: Map<string, Partial<Campaign>> = new Map(),
): Promise<Expected> {
  const owned = await programAccounts(w);
  const owed = new Map<string, Owed>();
  const add = (who: string, sol: bigint, usdc = 0n) => {
    const was = owed.get(who) ?? { sol: 0n, usdc: 0n };
    owed.set(who, { sol: was.sol + sol, usdc: was.usdc + usdc });
  };
  const lamportsOf = new Map(owned.map((a) => [a.address as string, a.lamports]));
  const campaigns = new Map(
    owned
      .filter((a) => a.tag === "campaign")
      .map((a) => [a.address as string, { ...decodeCampaign(raw(a.data)), ...override.get(a.address as string) }]),
  );
  const joins = owned
    .filter((a) => a.tag === "join")
    .map((a) => ({ ...decodeJoin(raw(a.data)), lamports: a.lamports }));
  for (const a of owned.filter((a) => a.tag === "entry")) {
    const e = decodeEntry(raw(a.data));
    const c = campaigns.get(e.campaign)!;
    const paid = entryOwed(c, e).amount + turboOwed(c, e);
    const rents =
      a.lamports +
      joins.filter((j) => j.campaign === e.campaign && j.baker === e.baker).reduce((s, j) => s + j.lamports, 0n);
    if (c.currency === Currency.Usdc) add(e.baker, rents, paid);
    else add(e.baker, rents + paid);
  }
  const pairs: [Address, Address][] = [];
  const vaultRent = BigInt(await w.rpc.call<number>("getMinimumBalanceForRentExemption", [0]));
  for (const [at, c] of campaigns) {
    const usdc = c.currency === Currency.Usdc;
    const share = creatorShareStatus(c);
    const prize = prizeReturnOf(c);
    const toCreator = (share.status === "due" ? share.amount : 0n) + prize.prize + prize.openingFee;
    add(c.creator, usdc ? 0n : toCreator, usdc ? toCreator : 0n);
    if (c.coCreator !== ZERO) pairs.push([c.creator, c.coCreator]);
    const question = c.question === ZERO ? 0n : (lamportsOf.get(c.question) ?? 0n);
    const tokenVault = usdc ? ((await account(w.rpc, await vaultTokenAddress(at as Address)))?.lamports ?? 0n) : 0n;
    add(c.rentPayer, (lamportsOf.get(at) ?? 0n) + vaultRent + question + tokenVault);
    check(c.origin !== Origin.House || share.status === "none", `${at}: a house campaign's share is Brot's`);
  }
  // An added prize's record: its rent back to its sponsor once settled (the prize itself is in the winners' pot).
  for (const a of owned.filter((a) => a.tag === "prizeSponsor"))
    add(decodePrizeSponsor(raw(a.data)).sponsor, a.lamports);
  for (const v of made.vouchers) {
    const found = owned.find((a) => a.address === v);
    if (found) add(decodeVoucher(raw(found.data)).loadedBy, found.lamports);
  }
  const before = new Map<string, Owed>();
  for (const who of walletsOf(w, made))
    before.set(who, { sol: await balance(w.rpc, who), usdc: await units(w, await ataAddress(who, w.mint)) });
  return { owed, pairs, before };
}

/** Each wallet's change, after the settlement, against what it was owed; the creator pairs summed. Returns the count. */
export async function expectPaidAsOwed(w: SwitchWorld, made: Made, x: Expected, adjust = new Map<string, Owed>()) {
  const gain = async (who: string): Promise<Owed> => {
    const b = x.before.get(who)!;
    const sol = (await balance(w.rpc, who)) - b.sol + (adjust.get(who)?.sol ?? 0n);
    const usdc = (await units(w, await ataAddress(who as Address, w.mint))) - b.usdc;
    return { sol, usdc };
  };
  const paired = new Set(x.pairs.flat() as string[]);
  let checked = 0;
  for (const who of walletsOf(w, made).filter((a) => !paired.has(a) && a !== w.feeRecipient.address)) {
    const want = x.owed.get(who) ?? { sol: 0n, usdc: 0n };
    const got = await gain(who);
    check(
      got.sol === want.sol && got.usdc === want.usdc,
      `${who}: received ${got.sol} lamports and ${got.usdc} units, owed ${want.sol} and ${want.usdc}`,
    );
    checked += 1;
  }
  for (const [a, b] of x.pairs) {
    const [ga, gb] = [await gain(a), await gain(b)];
    const [oa, ob] = [x.owed.get(a), x.owed.get(b)];
    const want = { sol: (oa?.sol ?? 0n) + (ob?.sol ?? 0n), usdc: (oa?.usdc ?? 0n) + (ob?.usdc ?? 0n) };
    check(
      ga.sol + gb.sol === want.sol && ga.usdc + gb.usdc === want.usdc,
      `the creator and its co-creator received their share and rents`,
    );
    checked += 2;
  }
  return checked;
}

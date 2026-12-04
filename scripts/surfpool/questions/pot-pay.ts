/**
 * Purpose: what a pot pays on the surfnet and what each wallet is owed (Sprint 56, lane qp; QUESTION-FORMATS-SPEC 7.2 to 7.5):
 *          every entry tallied, the snapshot (`pot_finalize`), then every entry settled, the fee, the creator's share, the
 *          opening prize and the close, all sent by the keeper's wallet. Before the first payment each wallet's due is read
 *          from the SDK's math (`potOwed`, `potOpeningReturn`, the snapshot's share, the rents of what closes): a baker its
 *          payout and Turbo in the pot's currency with its entry's and joins' rents, the creator its share and the prize back,
 *          the rent payer the rents of the pot, its vault, its Cake, its marker and its token vault. After the close each
 *          wallet's change must be exactly that and the lamports and units counted before equal those after.
 * Version: 0.1.0
 * Sprint:  56 (lane qp, Part A)
 */
import type { Address } from "@solana/kit";

import {
  Currency,
  decodeCake,
  decodePot,
  decodePotEntry,
  decodePotJoin,
  guessDistance,
  PROGRAM_ID,
  Origin,
  potEntryAddress,
  potOpeningReturn,
  potOwed,
  vaultTokenAddress,
  type Pot,
  type PotEntry,
} from "@brot/sdk/read";
import * as B from "@brot/sdk/tx";
import { ataAddress } from "@brot/sdk/tx";

import { account, balance, expectOk, send } from "../../validator/rpc";
import { expectPaidAsOwed, type Expected } from "../switches-check";
import { money, programAccounts, tokenAccounts, walletsOf, type Owned } from "../switches-ledger";
import type { Cx } from "./campaign-flow";
import { readPot, type PotRef } from "./pot-flow";
import { check, say } from "./world";
import { units } from "../usdc-world";

type Owed = { sol: bigint; usdc: bigint };

/** What every wallet is owed by the settlement to come (module documentation), and what each holds now. */
export async function potExpected(cx: Cx, p: PotRef): Promise<Expected> {
  const { w } = cx;
  const owned = await programAccounts(w);
  const raw = (data: Uint8Array) => ({ owner: PROGRAM_ID, data });
  const owed = new Map<string, Owed>();
  const add = (who: string, sol: bigint, usdc = 0n) => {
    const was = owed.get(who) ?? { sol: 0n, usdc: 0n };
    owed.set(who, { sol: was.sol + sol, usdc: was.usdc + usdc });
  };
  const pot = decodePot(raw(owned.find((a) => a.address === p.pot)!.data));
  const usdc = pot.currency === Currency.Usdc;
  const joins = owned
    .filter((a) => a.tag === "potJoin")
    .map((a) => ({ entry: decodePotJoin(raw(a.data)).entry, lamports: a.lamports }));
  for (const a of owned.filter((a) => a.tag === "potEntry")) {
    const e = decodePotEntry(raw(a.data));
    if (e.pot !== p.pot) continue;
    const owes = potOwed(await judged(pot, e, owned, p), e);
    const paid = owes.payout.amount + owes.turbo;
    const rents = joins.filter((j) => j.entry === a.address).reduce((sum, j) => sum + j.lamports, a.lamports);
    if (usdc) add(e.baker, rents, paid);
    else add(e.baker, rents + paid);
  }
  const back = potOpeningReturn(pot);
  const share = pot.origin === Origin.House ? 0n : pot.snapshot.share;
  const toCreator = share + back.prize + back.opening;
  add(pot.creator, usdc ? 0n : toCreator, usdc ? toCreator : 0n);
  const vaultRent = BigInt(await w.rpc.call<number>("getMinimumBalanceForRentExemption", [0]));
  const lam = (at: Address) => owned.find((a) => a.address === at)?.lamports ?? 0n;
  const tokenVault = usdc ? ((await account(w.rpc, await vaultTokenAddress(p.pot)))?.lamports ?? 0n) : 0n;
  add(pot.payer, lam(p.pot) + lam(p.cake) + lam(p.question) + vaultRent + tokenVault);
  const before = new Map<string, Owed>();
  for (const who of walletsOf(w, cx.made))
    before.set(who, { sol: await balance(w.rpc, who), usdc: await units(w, await ataAddress(who, w.mint)) });
  return { owed, pairs: [], before };
}

/**
 * A guess pot's entries win by their own distance, not by an answer (every entry lies on answer 0): the pot the SDK's `potOwed`
 * reads carries the winners mask of THIS entry, an entry winning when its guess is within the confirmed radius of the measure.
 */
async function judged(pot: Pot, e: PotEntry, owned: Owned[], p: PotRef): Promise<Pot> {
  if (pot.answerCount !== 0) return pot;
  const cake = decodeCake({ owner: PROGRAM_ID, data: owned.find((a) => a.address === p.cake)!.data });
  const inside = guessDistance(e.guess, cake.measured) <= pot.guess.radiusConfirmed;
  return { ...pot, winners: inside ? 1 : 0 };
}

/** Tallies, finalizes, settles every entry, collects, pays the share and the prize and closes; then counts. */
export async function payPot(cx: Cx, p: PotRef, o: { finalized?: boolean } = {}) {
  const { w } = cx;
  const usdc = cx.usdc ? { mint: w.mint } : undefined;
  const tx = async (label: string, ix: Awaited<ReturnType<typeof B.buildPotFinalize>>) =>
    expectOk(await send(w.rpc, cx.keeper, [ix]), `${p.label}: ${label}`);
  const entries = (await programAccounts(w))
    .filter((a) => a.tag === "potEntry")
    .map((a) => decodePotEntry({ owner: PROGRAM_ID, data: a.data }))
    .filter((e) => e.pot === p.pot);
  for (const e of entries) {
    const mine = decodePotEntry((await account(w.rpc, await potEntryAddress(p.pot, e.baker, e.answer)))!);
    if (mine.joinsTallied < mine.joinCount)
      await tx(
        "pot_tally",
        await B.buildPotTally({
          pot: p.pot,
          baker: e.baker,
          answer: e.answer,
          from: mine.joinsTallied,
          to: mine.joinCount,
        }),
      );
  }
  if (!o.finalized) await tx("pot_finalize", await B.buildPotFinalize({ pot: p.pot }));
  const owed = await potExpected(cx, p);
  const tokens = await tokenAccounts(w, cx.made);
  const before = await money(w, cx.made, tokens);
  for (const e of entries)
    await tx("pot_settle_entry", await B.buildPotSettleEntry({ pot: p.pot, baker: e.baker, answer: e.answer, usdc }));
  await tx("pot_collect_fee", await B.buildPotCollectFee({ pot: p.pot, usdc }));
  const pot = await readPot(cx, p.pot);
  if (pot.creatorShareSettled === 0 && pot.snapshot.share > 0n && pot.origin !== Origin.House)
    await tx(
      "pot_settle_creator_share",
      await B.buildPotSettleCreatorShare({ pot: p.pot, creator: pot.creator, usdc }),
    );
  await tx("pot_settle_prize", await B.buildPotSettlePrize({ pot: p.pot, recipient: pot.creator, usdc }));
  await tx("pot_close", await B.buildPotClose({ pot: p.pot, rentPayer: pot.payer, question: pot.question, usdc }));
  const left = await programAccounts(w);
  say("ledger", `program accounts left: ${left.length} (${[...new Set(left.map((a) => a.tag))].join(", ")})`);
  const after = await money(w, cx.made, tokens);
  check(
    after.lamports === before.lamports,
    `lamports counted before and after: ${before.lamports} = ${after.lamports}`,
  );
  check(after.usdc === before.usdc, `USDC units counted before and after: ${before.usdc} = ${after.usdc}`);
  const parties = await expectPaidAsOwed(w, cx.made, owed);
  return { parties, left: left.length, before, after };
}

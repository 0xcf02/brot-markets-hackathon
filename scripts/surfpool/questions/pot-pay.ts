/**
 * Purpose: what a pot pays on the surfnet and what each wallet is owed (Sprint 56, lane qp; QUESTION-FORMATS-SPEC 7.2 to 7.5): every entry
 *          tallied, the snapshot (`pot_finalize`), then every entry settled, the fee, the creator's share, the opening prize and the close,
 *          all sent by the keeper's wallet. Since the fix round the snapshot, the rates, the mode and the void reason are the SCENARIO's
 *          (./expect.ts, recomputed from the run's own stakes and the config), the SDK's `potOwed` runs over those, each entry must hold
 *          what the baker sent, and after the close the fee vault's gain is Brot's keep, nothing is left open but the config and the fee
 *          vault, and the lamports and units counted before equal those after.
 * Version: 0.2.0
 * Sprint:  56 (lane qp, Part A; the fix round)
 */
import type { Address } from "@solana/kit";

import {
  Currency,
  decodePot,
  decodePotEntry,
  decodePotJoin,
  guessDistance,
  Origin,
  PROGRAM_ID,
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
import { money, programAccounts, tokenAccounts, walletsOf } from "../switches-ledger";
import { units } from "../usdc-world";
import type { Cx } from "./campaign-flow";
import { allClosed, feeVaultHeld, ownersChecked } from "./closing";
import { potExpect, type Expect } from "./expect";
import { ratesOf } from "./facts";
import { holdGolden } from "./golden";
import { readPot, type PotRef } from "./pot-flow";
import { check, say } from "./world";

type Owed = { sol: bigint; usdc: bigint };

/** A guess pot's entry wins by its own distance, by the scenario's measure and radius (every entry lies on answer 0). */
function judged(pot: Pot, entry: PotEntry, e: Expect): Pot {
  if (pot.answerCount !== 0 || e.outcome === "Void") return pot;
  const inside = guessDistance(entry.guess, e.guess!.measured) <= e.guess!.radius;
  return { ...pot, winners: inside ? 1 : 0 };
}

/** What every wallet is owed by the settlement to come over the scenario's snapshot, and what each holds now. */
export async function potExpected(cx: Cx, p: PotRef, fields: Partial<Pot>, e: Expect): Promise<Expected> {
  const { w } = cx;
  const owned = await programAccounts(w);
  const raw = (data: Uint8Array) => ({ owner: PROGRAM_ID, data });
  const owed = new Map<string, Owed>();
  const add = (who: string, sol: bigint, usdc = 0n) => {
    const was = owed.get(who) ?? { sol: 0n, usdc: 0n };
    owed.set(who, { sol: was.sol + sol, usdc: was.usdc + usdc });
  };
  const pot: Pot = { ...decodePot(raw(owned.find((a) => a.address === p.pot)!.data)), ...fields };
  const usdc = pot.currency === Currency.Usdc;
  const joins = owned
    .filter((a) => a.tag === "potJoin")
    .map((a) => ({ entry: decodePotJoin(raw(a.data)).entry, lamports: a.lamports }));
  for (const a of owned.filter((a) => a.tag === "potEntry")) {
    const entry = decodePotEntry(raw(a.data));
    if (entry.pot !== p.pot) continue;
    const owes = potOwed(judged(pot, entry, e), entry);
    const paid = owes.payout.amount + owes.turbo;
    const rents = joins.filter((j) => j.entry === a.address).reduce((sum, j) => sum + j.lamports, a.lamports);
    if (usdc) add(entry.baker, rents, paid);
    else add(entry.baker, rents + paid);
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

/** Tallies, finalizes, settles every entry, collects, pays the share and the prize and closes; then counts. */
export async function payPot(cx: Cx, p: PotRef, e: Expect, o: { finalized?: boolean } = {}) {
  const { w } = cx;
  const usdc = cx.usdc ? { mint: w.mint } : undefined;
  const tx = async (label: string, ix: Awaited<ReturnType<typeof B.buildPotFinalize>>) =>
    expectOk(await send(w.rpc, cx.keeper, [ix]), `${p.label}: ${label}`);
  const entries = (await programAccounts(w))
    .filter((a) => a.tag === "potEntry")
    .map((a) => decodePotEntry({ owner: PROGRAM_ID, data: a.data }))
    .filter((x) => x.pot === p.pot);
  for (const en of entries) {
    const mine = decodePotEntry((await account(w.rpc, await potEntryAddress(p.pot, en.baker, en.answer)))!);
    if (mine.joinsTallied < mine.joinCount)
      await tx(
        "pot_tally",
        await B.buildPotTally({
          ...{ pot: p.pot, baker: en.baker, answer: en.answer },
          ...{ from: mine.joinsTallied, to: mine.joinCount },
        }),
      );
  }
  if (!o.finalized) await tx("pot_finalize", await B.buildPotFinalize({ pot: p.pot }));
  const stored = await readPot(cx, p.pot);
  const rates = await ratesOf(cx);
  const joins = cx.facts.joins.filter((j) => j.owner === p.pot);
  const mine = potExpect(rates, cx.facts.opens.get(p.pot)!.quote, stored, joins, e);
  for (const en of entries) {
    const sent = joins.filter((j) => j.baker === en.baker && j.answer === en.answer);
    const [amount, turbo] = [sent.reduce((s, j) => s + j.amount, 0n), sent.reduce((s, j) => s + j.turbo, 0n)];
    check(
      en.amount === amount && en.turbo === turbo,
      `an entry holds ${en.amount}/${en.turbo}, the baker sent ${amount}/${turbo}`,
    );
  }
  if (e.outcome !== "Void" && e.winners !== undefined)
    check(stored.winners === e.winners, `the pot's winners ${stored.winners} are not the scenario's ${e.winners}`);
  const fields: Partial<Pot> = {
    ...{ settleMode: mine.snap.mode, voidReason: stored.voidReason },
    snapshot: {
      ...{ ...stored.snapshot, fee: mine.snap.fee, share: mine.snap.share, distributable: mine.snap.distributable },
      ...(e.outcome === "Void" ? {} : { earlyWrong: mine.sums.wrong, weightedRight: mine.sums.weightedRight }),
    },
  };
  const owed = await potExpected(cx, p, fields, e);
  ownersChecked(w, cx.made, owed.owed);
  const tokens = await tokenAccounts(w, cx.made);
  const before = await money(w, cx.made, tokens);
  for (const en of entries)
    await tx("pot_settle_entry", await B.buildPotSettleEntry({ pot: p.pot, baker: en.baker, answer: en.answer, usdc }));
  await tx("pot_collect_fee", await B.buildPotCollectFee({ pot: p.pot, usdc }));
  const pot = await readPot(cx, p.pot);
  if (pot.creatorShareSettled === 0 && pot.snapshot.share > 0n && pot.origin !== Origin.House)
    await tx(
      "pot_settle_creator_share",
      await B.buildPotSettleCreatorShare({ pot: p.pot, creator: pot.creator, usdc }),
    );
  await tx("pot_settle_prize", await B.buildPotSettlePrize({ pot: p.pot, recipient: pot.creator, usdc }));
  await tx("pot_close", await B.buildPotClose({ pot: p.pot, rentPayer: pot.payer, question: pot.question, usdc }));
  const left = await allClosed(w);
  const after = await money(w, cx.made, tokens);
  check(
    after.lamports === before.lamports,
    `lamports counted before and after: ${before.lamports} = ${after.lamports}`,
  );
  check(after.usdc === before.usdc, `USDC units counted before and after: ${before.usdc} = ${after.usdc}`);
  holdGolden(cx, owed.owed);
  const parties = await expectPaidAsOwed(w, cx.made, owed);
  const gain = await feeVaultHeld(cx, mine.kept);
  say("fee vault", `gained ${gain.sol} lamports and ${gain.usdc} units; Brot keeps ${mine.kept.brot}`);
  return { parties, left, before, after };
}

/**
 * Purpose: R3's poster barred from the four joins, the SDK's mirror against the binary (QUESTION-FORMATS-SPEC 1.0.8 section 5.3; Sprint 55's fix
 *          round, decided by Ronaldo 2026-12-03): on an R3 campaign (kind 19, its Cake carrying the ledger flag) `LedgerRules.poster` may not join,
 *          `OperatorCannotJoin`, at `user_join_campaign`, `sponsor_join_campaign`, `seeder_join_campaign` and `user_join_with_voucher`. `checkJoin` and
 *          `checkSealedEntry` (given the account) say the same as the program; the builders' `r3` puts `LedgerRules` first after the listed slots, before
 *          a USDC tail (their bytes are sent as they are); another wallet joins; a campaign that is not R3 reads nothing and bars nobody; with no
 *          `ledgerRules` or no `baker` the preview says it did not check (`posterUnchecked`). Needs the SBF build (lane qp's fix round). Filter:
 *          `bun test tests/ -t "R3's poster at the joins"`.
 * Version: 0.1.0
 * Sprint:  55 (lane qw, fix round, Part 2)
 */
import { describe, expect, test } from "bun:test";
import { AccountRole, generateKeyPairSigner, lamports, type Address, type Instruction } from "@solana/kit";

import * as R from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import { nextJoinIndex, readCampaign } from "../brot/flows";
import * as P from "../brot/program";
import { openCake } from "../brot/questions-cake-flow";
import { Format, onGrid, Source, type CakeAsk } from "../brot/questions-cake-kit";
import { adminSetLedgerIx, ask, ledgerWorld, openLedger } from "../brot/questions-ledger-kit";
import { sealedEntryIx } from "../brot/sealed-support";
import { expectError, expectOk, now, send } from "../brot/setup";
import type { UsdcWorld } from "../brot/usdc-support";
import { seederIx, spendIx } from "../brot/vouchers";
import { raw } from "./pot-open-both";

type Signer = Awaited<ReturnType<typeof generateKeyPairSigner>>;
const none = P.SYSTEM_PROGRAM_ID as Address;
const fund = (w: UsdcWorld, who: Signer) => w.client.svm.airdrop(who.address, lamports(10_000n * P.SOL));

/** An R3 campaign (question 112) open for joins. */
async function r3World() {
  const { w, poster } = await ledgerWorld();
  const o = await openLedger(w, ask(112, w, []));
  expectOk(o.sent);
  return { w, poster, o };
}

/** The ledger rules as fetched (`null` when never created) and the SDK's `checkJoin` for `baker`. */
async function sdkJoin(w: UsdcWorld, campaign: Address, baker: Signer, withRules = true) {
  const c = R.decodeCampaign(raw(w, campaign)!);
  const clock = w.client.svm.getClock();
  const rules = raw(w, await P.ledgerRulesPda());
  return R.checkJoin({
    campaign: c,
    config: R.decodeGlobalConfig(raw(w, await P.configPda())!),
    entry: null,
    metric: raw(w, c.metricAccount as Address)!,
    chain: { unixTimestamp: clock.unixTimestamp, slot: clock.slot, epoch: clock.epoch },
    side: P.Side.Yes,
    amount: P.SOL,
    baker: baker.address,
    ledgerRules: withRules ? rules : undefined,
  });
}

describe("R3's poster at the joins: the SDK's mirror against the binary", () => {
  test("checkJoin and the program: the poster is refused, another wallet and the unset key join", async () => {
    const { w, poster, o } = await r3World();
    const baker = await generateKeyPairSigner();
    fund(w, baker);
    fund(w, poster);
    const userJoin = async (who: Signer) =>
      T.buildJoinCampaign({
        baker: who,
        campaign: o.campaign,
        metricAccount: readCampaign(w, o.campaign).metric_account as Address,
        side: P.Side.Yes,
        amount: P.SOL,
        minReturnBps: 0,
        expectedEntryTotal: 0n,
        joinIndex: await nextJoinIndex(w, o.campaign, who.address),
        r3: true,
      });
    const ix = await userJoin(poster);
    expect(ix.accounts?.length).toBe(12);
    expect(ix.accounts?.at(-1)).toEqual({ address: await P.ledgerRulesPda(), role: AccountRole.READONLY });
    const verdict = async (who: Signer) => {
      const sdk = await sdkJoin(w, o.campaign, who);
      const sent = await send(w, [await userJoin(who)], { bare: true });
      return {
        sdk: sdk.ok ? "accepted" : sdk.refusal.errorName,
        program: sent.ok ? "accepted" : (R.errorName(sent.code ?? -1) ?? `code ${sent.code}`),
      };
    };
    expect(await verdict(poster)).toEqual({ sdk: "OperatorCannotJoin", program: "OperatorCannotJoin" });
    expect(await verdict(baker)).toEqual({ sdk: "accepted", program: "accepted" });
    // The bar reads the poster as stored: unset, the same key joins, and the preview says so.
    expectOk(await send(w, [await adminSetLedgerIx(w.admin, none)]));
    expect(await verdict(poster)).toEqual({ sdk: "accepted", program: "accepted" });
  });

  test("the preview says when it did not check: no ledger rules given, or no baker; a campaign that is not R3 reads nothing", async () => {
    const { w, poster, o } = await r3World();
    const unchecked = await sdkJoin(w, o.campaign, poster, false);
    expect(unchecked.ok && unchecked.posterUnchecked).toBe(true);
    const checked = await sdkJoin(w, o.campaign, await generateKeyPairSigner());
    expect(checked.ok && checked.posterUnchecked).toBeUndefined();
    // A price duel on kind 19 whose Cake carries no ledger flag: the poster is no one there.
    const duel: CakeAsk = {
      format: Format.Duel,
      subjects: [
        { source: Source.PythPrice, group: 0, feed: "SOL" },
        { source: Source.PythPrice, group: 1, feed: "ETH" },
      ],
      deadlineAt: onGrid(now(w.client) + 7n * P.DAY),
    };
    const other = await openCake(w, duel, "house");
    expectOk(other.sent);
    const plain = await sdkJoin(w, other.campaign, poster, false);
    expect(plain.ok && plain.posterUnchecked).toBeUndefined();
    expect(plain.ok).toBe(true);
  });

  test("the sealed entry: checkSealedEntry refuses the poster as the program does; the builder's r3 puts the account in", async () => {
    const { w, poster, o } = await r3World();
    fund(w, poster);
    const base = await sealedEntryIx(w, poster, o.campaign, { side: P.Side.Yes });
    const ix = await T.withLedgerJoin(base, true);
    expect(ix.accounts?.length).toBe(base.accounts!.length + 1);
    expectError(await send(w, [ix], { bare: true }), "OperatorCannotJoin");
    const c = R.decodeCampaign(raw(w, o.campaign)!);
    const rules = raw(w, await P.ledgerRulesPda());
    const config = R.decodeGlobalConfig(raw(w, await P.configPda())!);
    const clock = w.client.svm.getClock();
    const input = {
      campaignAddress: o.campaign,
      campaign: c,
      config,
      sponsor: poster.address,
      entry: null,
      sealedFee: null,
      metric: raw(w, c.metricAccount as Address)!,
      solUsd: raw(w, R.SOL_USD_ACCOUNT as Address)!,
      chain: { unixTimestamp: clock.unixTimestamp, slot: clock.slot, epoch: clock.epoch },
      side: P.Side.Yes,
      entryUsd: 500n,
      maxLamports: 100n * P.SOL,
      ledgerRules: rules,
    };
    const sdk = R.checkSealedEntry(input);
    expect(sdk.ok ? "accepted" : sdk.refusal.errorName).toBe("OperatorCannotJoin");
    const other = R.checkSealedEntry({ ...input, sponsor: (await generateKeyPairSigner()).address });
    expect(other.ok ? "accepted" : other.refusal.errorName).not.toBe("OperatorCannotJoin");
  });

  test("the seeder's join and the voucher's: the account leads their tail, and the poster is refused at both", async () => {
    const { w, poster, o } = await r3World();
    fund(w, poster);
    const seeder: Instruction = await T.withLedgerJoin(await seederIx(w, poster, o.campaign, 50n), true);
    expectError(await send(w, [seeder], { bare: true }), "OperatorCannotJoin");
    const voucher: Instruction = await T.withLedgerJoin(await spendIx(w, poster, o.campaign), true);
    expect(voucher.accounts?.at(-1)?.address).toBe(await P.ledgerRulesPda());
    expectError(await send(w, [voucher], { bare: true }), "OperatorCannotJoin");
  });
});

describe("the joins' builders: r3 puts LedgerRules before a USDC tail, and a campaign that is not R3 gets none", () => {
  test("shape", async () => {
    const baker = await generateKeyPairSigner();
    const campaign = await P.campaignPda(7n);
    const mint = (await generateKeyPairSigner()).address;
    const args = {
      baker,
      campaign,
      metricAccount: P.BTC_USD_ACCOUNT,
      side: P.Side.Yes,
      amount: 1n,
      minReturnBps: 0,
      expectedEntryTotal: 0n,
      joinIndex: 0,
    };
    const plain = await T.buildJoinCampaign(args);
    const r3 = await T.buildJoinCampaign({ ...args, r3: true });
    expect(r3.accounts?.length).toBe(plain.accounts!.length + 1);
    expect([...r3.accounts!].slice(0, plain.accounts!.length)).toEqual([...plain.accounts!]);
    const rules = { address: await P.ledgerRulesPda(), role: AccountRole.READONLY };
    expect(r3.accounts?.at(-1)).toEqual(rules);
    const usdc = await T.buildJoinCampaign({ ...args, r3: true, usdc: { mint } });
    // listed slots, then the rules, then the token tail (the token program first)
    expect(usdc.accounts?.[plain.accounts!.length]).toEqual(rules);
    expect(usdc.accounts?.[plain.accounts!.length + 1]?.address).toBe(R.SPL_TOKEN_PROGRAM_ID);
  });
});

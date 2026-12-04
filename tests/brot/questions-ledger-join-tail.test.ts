/**
 * Purpose: the four joins' success paths on an R3 campaign, sent exactly as the SDK builds them (`r3: true`: `LedgerRules` first after the listed
 *          slots, before a USDC tail) and `send(.., { bare: true })`, NOT through the kit's automatic `LedgerRules` insertion (./ledger-rules-tail.ts,
 *          which is why the delta red team's D-2 went unseen): a wallet that is not the poster has its sealed entry, its seeder join and its voucher
 *          join accepted, on a SOL campaign and on a USDC one (the sealed fee and the voucher's token account read from the tail the join used, not
 *          from one that still leads with the rules account); the poster's are refused (`OperatorCannotJoin`, 6332) in both currencies.
 *          Needs the SBF build. Filter: `bun test tests/ -t "R3 join tail"`.
 * Version: 0.1.0
 * Sprint:  55 (the train fix round, D-2)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner, lamports, type Address, type Instruction } from "@solana/kit";

import {
  buildJoinWithVoucher,
  buildSeederJoinCampaign,
  buildSponsorJoinCampaign,
  buildVoucherLoad,
} from "@brot/sdk/tx";

import { nextJoinIndex, readCampaign, readConfig } from "./flows";
import * as P from "./program";
import { ask, ledgerWorld, openLedger } from "./questions-ledger-kit";
import { entryTotal } from "./sealed-support";
import { expectError, expectOk, send, type World } from "./setup";
import { vaultTokenPda } from "./usdc-kit";
import { fundUsdc, USD, usdcBaker, type UsdcWorld } from "./usdc-support";
import { load as loadVoucher, seederCost } from "./vouchers";

type Signer = Awaited<ReturnType<typeof generateKeyPairSigner>>;
const fund = (w: World, who: Signer) => w.client.svm.airdrop(who.address, lamports(10_000n * P.SOL));

/** The three joins of a sealed entry, a seeder and a voucher, as the SDK builds them with `r3: true` (and `usdc` on a USDC campaign). */
async function joins(w: UsdcWorld, who: Signer, campaign: Address, usdc: boolean) {
  const common = { campaign, metricAccount: readCampaign(w, campaign).metric_account as Address, minReturnBps: 0 };
  const joinIndex = await nextJoinIndex(w, campaign, who.address);
  const expectedEntryTotal = await entryTotal(w, campaign, who.address);
  const expectedParamsVersion = Number((await readConfig(w)).params_version);
  const extra = { r3: true, ...(usdc ? { usdc: w.usdc } : {}) };
  const sealed = await buildSponsorJoinCampaign({
    ...{ sponsor: who, side: P.Side.Yes, entryUsd: 500n, expectedParamsVersion, joinIndex },
    ...{ ...common, maxLamports: usdc ? 500n * USD : 100n * P.SOL, expectedEntryTotal, ...extra },
  });
  const seeder = await buildSeederJoinCampaign({
    ...{ seeder: who, side: P.Side.No, usd: 500n, expectedParamsVersion, joinIndex },
    ...{ ...common, maxLamports: usdc ? 500n * USD : seederCost(w, 500n), expectedEntryTotal, ...extra },
  });
  const voucher = await buildJoinWithVoucher({
    ...{ baker: who, nonce: 0n, loader: w.voucherAuthority.address, side: P.Side.Yes, joinIndex },
    ...{ ...common, expectedEntryTotal, ...extra },
  });
  return { sealed, seeder, voucher } as Record<string, Instruction>;
}

/** An R3 campaign (question 112) in the currency asked, and a voucher of `who` loaded in the same currency. */
async function world(usdc: boolean) {
  const { w, poster } = await ledgerWorld();
  const o = await openLedger(w, ask(112, w, [], usdc ? { usdc: true } : {}));
  expectOk(o.sent);
  const authority = w.voucherAuthority;
  const loadFor = async (who: Signer) => {
    if (!usdc) return expectOk(await loadVoucher(w, authority, who.address, 5n * P.SOL));
    await fundUsdc(w, authority.address, 50n * USD);
    const ix = await buildVoucherLoad({
      loader: authority,
      baker: who.address,
      lamports: 5n * USD,
      nonce: 0n,
      usdc: w.usdc,
    });
    return expectOk(await send(w, [ix]));
  };
  const wallet = async () => {
    const who = usdc ? await usdcBaker(w) : await generateKeyPairSigner();
    if (!usdc) fund(w, who);
    await loadFor(who);
    return who;
  };
  return { w, poster, campaign: o.campaign, wallet };
}

for (const [name, usdc] of [
  ["SOL", false],
  ["USDC", true],
] as const) {
  describe(`R3 join tail: a ${name} campaign`, () => {
    test("a non-poster's sealed entry, seeder join and voucher join are accepted, sent as the SDK builds them", async () => {
      const { w, campaign, wallet } = await world(usdc);
      const who = await wallet();
      const built = await joins(w, who, campaign, usdc);
      // `LedgerRules` leads the tail on every one (after the 12, 11 and 13 listed slots): bare, with no help from the kit.
      const rules = await P.ledgerRulesPda();
      for (const [which, at] of [
        ["sealed", 12],
        ["seeder", 11],
        ["voucher", 13],
      ] as const)
        expect(built[which]!.accounts?.[at]?.address, which).toBe(rules);
      const sealed = expectOk(await send(w, [built.sealed!], { bare: true }));
      expect(sealed.events.some((e) => e.name === "SealedFeeHeld")).toBe(true);
      // The next joins of the same wallet need their own index and entry total, read now.
      const again = await joins(w, who, campaign, usdc);
      expectOk(await send(w, [again.seeder!], { bare: true }));
      const last = await joins(w, who, campaign, usdc);
      const used = expectOk(await send(w, [last.voucher!], { bare: true }));
      expect(used.events.some((e) => e.name === "VoucherUsed")).toBe(true);
      // A USDC voucher's token account is emptied and closed through the tail the join used.
      if (usdc)
        expect(w.client.svm.getAccount(await vaultTokenPda(await P.voucherPda(who.address, 0n))).exists).toBe(false);
    });

    test("the poster's are refused with OperatorCannotJoin, bare, in the same shape", async () => {
      const { w, poster, campaign } = await world(usdc);
      if (usdc) await fundUsdc(w, poster.address, 1_000n * USD);
      fund(w, poster);
      for (const ix of Object.values(await joins(w, poster, campaign, usdc)))
        expectError(await send(w, [ix], { bare: true }), "OperatorCannotJoin");
    });
  });
}

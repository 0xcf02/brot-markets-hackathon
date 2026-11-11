/**
 * Purpose: the BD's fixed pay in USDC (Sprint 31's fix round, decision D, Ronaldo 2026-10-25: "paid directly in USDC,
 *          never converted to SOL"), no cluster: a BD statement's `earned_usdc` becomes a USDC line to the BD's
 *          associated token account (created in the same transaction when missing, its rent in the SOL funding), the
 *          dry run asks the multisig for the USDC under the batch's memo beside the SOL, the batch is refused until the
 *          vault's USDC is there too (a stranger's USDC never counts), the plan carries its `usdc` part and passes the
 *          signer's field checks, the `TransferChecked` that lands is recorded by memo, and the public report shows the
 *          fixed pay in USDC. A mint of other decimals, a missing mint, a token account address holding another
 *          account, a fixed pay that is not whole thousands of USDC and USDC in another program are refused or held.
 * Version: 0.1.0 (the fix round, decision D)
 * Sprint:  31 (the payout pipeline)
 */
import { describe, expect, test } from "bun:test";

import { payoutDomain } from "../src/domains";
import { fundedFor, paidByWallet } from "../src/payouts/ledger";
import { checkPlan } from "../src/payouts/plan-check";
import { planDigest } from "../src/payouts/plan-file";
import { FEE_PER_LINE, PROGRAMS } from "../src/payouts/programs";
import { publicReport } from "../src/payouts/report";
import { recordPayouts } from "../src/payouts/routine";
import { ataOf, TOKEN_PROGRAM } from "../src/payouts/usdc";
import { openDomain } from "../src/store";
import { AT, MINT, MULTISIG, OPS, SOL, tokenAccountBytes, USDC } from "./kit";
import { preparer, RENT, statement, TOKEN_RENT, usdcChain } from "./payout-kit";

const [BD1, BD2, STRANGER] = [AT("a"), AT("b"), AT("z")];
const FIXED = 1_000n * USDC;

describe("the fixed pay in USDC", () => {
  test("a USDC line to the BD's own account, funded in USDC, signed as data, landed, reported in USDC", async () => {
    const { chain, source, vault } = await usdcChain();
    const ledger = openDomain(":memory:", payoutDomain("bd"));
    const prepare = preparer(chain, ledger, PROGRAMS.bd, statement("bd", [[BD1, SOL, FIXED]]), OPS, { usdcMint: MINT });
    const dry = await prepare(true);
    const ata = await ataOf(BD1, MINT);
    expect(dry.plan.send.map((l) => [l.asset, l.amount, l.tokenAccount, l.createAta])).toEqual([
      ["sol", SOL, null, false],
      ["usdc", FIXED, ata, true],
    ]);
    const needed = SOL + 2n * FEE_PER_LINE + TOKEN_RENT;
    expect([dry.plan.needed, dry.plan.funding.requested, dry.plan.funding.usdc?.requested]).toEqual([
      needed,
      needed + RENT,
      FIXED,
    ]);
    expect(dry.summary).toContain("so the multisig sends 1000.000000 USDC, with the memo brot-funding:bd:1");
    chain.multisigTransfer(OPS, needed + RENT, "brot-funding:bd:1");
    chain.balances.set(OPS, { lamports: needed + RENT });
    const digest = planDigest(dry.plan);
    await expect(prepare(false, digest)).rejects.toThrow("ask the multisig for 0.000000000 SOL and 1000.000000 USDC");
    chain.multisigTokenTransfer(AT("w"), source, FIXED, "brot-funding:bd:1", STRANGER); // not the vault: never counted
    chain.balances.set(source, {
      lamports: TOKEN_RENT,
      owner: TOKEN_PROGRAM,
      data: tokenAccountBytes(MINT, OPS, FIXED),
    });
    await expect(prepare(false, digest)).rejects.toThrow("and 1000.000000 USDC under the memo brot-funding:bd:1");
    chain.multisigTokenTransfer(vault, source, FIXED, "brot-funding:bd:1");
    const real = await prepare(false, digest);
    expect([real.written, fundedFor(ledger, 1, "usdc")]).toEqual([true, FIXED]);
    const plan = checkPlan(JSON.parse(real.file!.text));
    expect(plan.usdc).toMatchObject({ mint: MINT, decimals: 6, source, total_units: `${FIXED}` });
    expect(plan.lines[1]).toEqual({
      ...{ idx: 2, wallet: BD1, memo: "brot-bd:1:2", asset: "usdc", units: `${FIXED}` },
      ...{ token_account: ata, create_ata: true },
    });
    chain.transfer(OPS, BD1, SOL, "brot-bd:1:1");
    chain.tokenTransfer(OPS, source, ata, BD1, FIXED, "brot-bd:1:2");
    const rec = await recordPayouts({
      rpc: chain.rpc(),
      ledger,
      program: PROGRAMS.bd,
      payer: OPS,
      multisig: MULTISIG,
      usdcMint: MINT,
    });
    expect(rec.scan.recorded.map((r) => [r.landing.asset, r.landing.wallet, r.note])).toEqual([
      ["sol", BD1, null],
      ["usdc", BD1, null],
    ]);
    expect([...paidByWallet(ledger, "usdc")]).toEqual([[BD1, FIXED]]);
    const report = publicReport(ledger, PROGRAMS.bd, 1);
    for (const part of [`${BD1} 1.000000000 SOL`, `${BD1} 1000.000000 USDC`, "Fixed pay 1000.000000 USDC"])
      expect(report).toContain(part);
    expect(report).toContain("received 1000.000000 USDC under brot-funding:bd:1");
    expect((await prepare(true)).plan.send).toEqual([]);
  });

  test("a wrong mint, a missing one, a token account address holding another account: refused or held", async () => {
    const statementOf = () =>
      statement("bd", [
        [BD1, 0n, FIXED],
        [BD2, 0n, FIXED],
      ]);
    const nine = await usdcChain(0n, 9);
    const at = (chain: typeof nine.chain) =>
      preparer(chain, openDomain(":memory:", payoutDomain("bd")), PROGRAMS.bd, statementOf(), OPS, { usdcMint: MINT });
    await expect(at(nine.chain)(true)).rejects.toThrow("has 9 decimals, not 6");
    const { chain } = await usdcChain();
    chain.balances.delete(MINT);
    await expect(at(chain)(true)).rejects.toThrow("mint does not exist");
    await expect(
      preparer(chain, openDomain(":memory:", payoutDomain("bd")), PROGRAMS.bd, statementOf())(true),
    ).rejects.toThrow("the mint is needed");
    const ok = await usdcChain();
    ok.chain.balances.set(await ataOf(BD1, MINT), {
      lamports: 1n,
      owner: TOKEN_PROGRAM,
      data: tokenAccountBytes(MINT, STRANGER, 0n),
    });
    ok.chain.balances.set(BD2, { lamports: 1n, owner: TOKEN_PROGRAM, data: tokenAccountBytes(MINT, STRANGER, 0n) });
    const p = await at(ok.chain)(true);
    expect(p.plan.held.map((h) => [h.wallet, h.reason])).toEqual([
      [BD1, "its associated token account's address holds another account"],
      [BD2, "a token account, not a wallet: the fixed pay goes to a wallet's own account"],
    ]);
    expect(p.plan.send).toEqual([]);
    expect(() => statement("bd", [[BD1, 0n, FIXED + 1n]])).toThrow("whole thousands of USDC");
    expect(() => statement("seeder-rebate", [[BD1, 0n, FIXED]])).toThrow("USDC in the bd and sponsor-bd programs only");
    expect(() => statement("vouchers", [[BD1, 0n, FIXED]])).toThrow("USDC in the bd and sponsor-bd programs only");
  });

  test("the sponsor's BD on a USDC prize: any units, a USDC line to the BD's own account (2026-11-11)", async () => {
    const { chain } = await usdcChain();
    const ledger = openDomain(":memory:", payoutDomain("sponsor-bd"));
    const earned = 75_000_000n; // 10% of Brot's part of a US$500 prize at 85%: 75 USDC, not whole thousands
    const program = PROGRAMS["sponsor-bd"];
    const dry = await preparer(chain, ledger, program, statement("sponsor-bd", [[BD1, 0n, earned]]), OPS, {
      usdcMint: MINT,
    })(true);
    expect(dry.plan.send.map((l) => [l.asset, l.amount, l.tokenAccount, l.createAta])).toEqual([
      ["usdc", earned, await ataOf(BD1, MINT), true],
    ]);
    expect(dry.plan.funding.usdc?.requested).toBe(earned);
  });
});

/**
 * Purpose: the weekly payout pipeline (Sprint 31; spec 1.0 §9.4; flows §3.13, §3.14), no cluster: a BD batch from its
 *          statement, approved by a dry run that names the funding and the lines' digest, refused until the multisig
 *          vault's funding lands under `brot-funding:bd:<batch>` (seen inside the multisig's own instruction) and with
 *          any other digest, then written with its plan (JSON, checked as the signer checks it, its SHA-256 kept); the
 *          lines paid, recorded by memo, reported in public with the funding; nothing owed twice; another program's
 *          memo never read as this one's. Since the fix round: the funding gate per batch, two programs on one
 *          operations wallet, both dry runs before either funding, one batch never spending the other's funding; a
 *          funding from anyone but the vault kept and never counted; a line paid in full whatever its size (no cap,
 *          §9.4); and a voucher batch, one voucher per baker at a fresh nonce, landed from the `VoucherLoaded` event.
 * Version: 0.1.0 (the fix round)
 * Sprint:  31 (the payout pipeline)
 */
import { describe, expect, test } from "bun:test";
import { address } from "@solana/kit";
import { voucherAddress } from "@brot/sdk/read";

import { payoutDomain } from "../src/domains";
import { parseEarned } from "../src/payouts/earned";
import { fundedFor, outstandingFor, paidByWallet } from "../src/payouts/ledger";
import { checkPlan } from "../src/payouts/plan-check";
import { planDigest } from "../src/payouts/plan-file";
import { FEE_PER_LINE, PROGRAMS } from "../src/payouts/programs";
import { publicReport } from "../src/payouts/report";
import { recordPayouts } from "../src/payouts/routine";
import { openDomain } from "../src/store";
import { AT, AUTHORITY, MULTISIG, OPS, PayerChain, SOL } from "./kit";
import { preparer, RENT, statement } from "./payout-kit";

const [BD1, BD2, BAKER, STRANGER] = [AT("a"), AT("b"), AT("c"), AT("z")];
const record = (chain: PayerChain, ledger: ReturnType<typeof openDomain>, program = PROGRAMS.bd, payer = OPS) =>
  recordPayouts({ rpc: chain.rpc(), ledger, program, payer, multisig: MULTISIG });

describe("the payout pipeline", () => {
  test("a BD batch: dry run and funding, written once funded and approved, paid, recorded, reported, once", async () => {
    const chain = new PayerChain();
    const ledger = openDomain(":memory:", payoutDomain("bd"));
    const prepare = preparer(
      chain,
      ledger,
      PROGRAMS.bd,
      statement("bd", [
        [BD1, 3n * SOL],
        [BD2, SOL / 2n],
      ]),
    );
    const dry = await prepare(true);
    const needed = 3n * SOL + SOL / 2n + 2n * FEE_PER_LINE;
    expect(dry.plan.funding).toMatchObject({
      memo: "brot-funding:bd:1",
      total: 3_500_000_000n,
      requested: needed + RENT,
    });
    expect(dry.summary).toContain("the multisig sends 3.500900880 SOL, with the memo brot-funding:bd:1");
    const digest = planDigest(dry.plan);
    expect(dry.summary).toContain(`Lines' digest, to approve: ${digest}`);
    await expect(prepare(false, digest)).rejects.toThrow(
      "ask the multisig for 3.500900880 SOL under the memo brot-funding:bd:1",
    );
    chain.multisigTransfer(OPS, needed + RENT, "brot-funding:bd:1");
    chain.balances.set(OPS, { lamports: needed + RENT });
    await expect(prepare(false, "f".repeat(64))).rejects.toThrow("not the ones approved");
    const real = await prepare(false, digest);
    expect([real.written, real.plan.checked]).toEqual([true, true]); // its funding was recorded by the refused run
    expect(fundedFor(ledger, 1)).toBe(needed + RENT);
    const plan = checkPlan(JSON.parse(real.file!.text));
    expect(plan.lines.map((l) => [l.memo, l.wallet, l.asset])).toEqual([
      ["brot-bd:1:1", BD1, "sol"],
      ["brot-bd:1:2", BD2, "sol"],
    ]);
    expect(ledger.db.query("SELECT plan_sha256, lines_digest FROM batches").get()).toEqual({
      ...{ plan_sha256: real.file!.sha256, lines_digest: digest },
    });
    chain.transfer(OPS, BD1, 3n * SOL, "brot-bd:1:1");
    chain.transfer(OPS, BD2, SOL / 2n, "brot-bd:1:2");
    chain.transfer(OPS, BD2, SOL, "brot-sponsor-bd:1:2"); // another program's line: never this ledger's
    const rec = await record(chain, ledger);
    expect(rec.scan.recorded.map((r) => [r.landing.wallet, r.note])).toEqual([
      [BD1, null],
      [BD2, null],
    ]);
    expect([...paidByWallet(ledger)]).toEqual([
      [BD1, 3n * SOL],
      [BD2, SOL / 2n],
    ]);
    const report = publicReport(ledger, PROGRAMS.bd, 1);
    expect(report).toContain(`${BD1} 3.000000000 SOL`);
    expect(report).toContain("received 3.500900880 SOL under brot-funding:bd:1");
    expect(report).not.toContain("band");
    const again = await prepare(true);
    expect([again.plan.send.length, again.plan.funding.requested]).toEqual([0, 0n]);
  });

  test("two programs on one operations wallet: both dry runs first, each batch funded and gated on its own", async () => {
    const chain = new PayerChain();
    const [bd, sponsor] = [
      openDomain(":memory:", payoutDomain("bd")),
      openDomain(":memory:", payoutDomain("sponsor-bd")),
    ];
    const bdPrep = preparer(chain, bd, PROGRAMS.bd, statement("bd", [[BD1, 2n * SOL]]));
    const others = () => ({ othersOutstanding: outstandingFor(bd, OPS, FEE_PER_LINE) });
    const spPrep = preparer(chain, sponsor, PROGRAMS["sponsor-bd"], statement("sponsor-bd", [[BD2, SOL]]));
    const [bdDry, spDry] = [await bdPrep(true), await spPrep(true, undefined, others())];
    expect([bdDry.plan.funding.requested, spDry.plan.funding.requested]).toEqual([
      2n * SOL + FEE_PER_LINE + RENT,
      SOL + FEE_PER_LINE + RENT,
    ]);
    // Only bd's funding lands: the wallet holds more than sponsor-bd needs, but none of it is sponsor-bd's.
    chain.multisigTransfer(OPS, bdDry.plan.funding.requested, "brot-funding:bd:1");
    chain.balances.set(OPS, { lamports: bdDry.plan.funding.requested + 5n * SOL });
    expect((await bdPrep(false, planDigest(bdDry.plan))).written).toBe(true);
    await expect(spPrep(false, planDigest(spDry.plan), others())).rejects.toThrow(
      "ask the multisig for 1.000005000 SOL under the memo brot-funding:sponsor-bd:1",
    );
    chain.multisigTransfer(OPS, spDry.plan.funding.requested, "brot-funding:sponsor-bd:1");
    chain.balances.set(OPS, { lamports: bdDry.plan.funding.requested + spDry.plan.funding.requested });
    const sp = await spPrep(false, planDigest(spDry.plan), others());
    expect([sp.written, fundedFor(sponsor, 1), fundedFor(bd, 1)]).toEqual([
      true,
      spDry.plan.funding.requested,
      bdDry.plan.funding.requested,
    ]);
  });

  test("a funding from anyone but the multisig vault is kept as evidence and never counted", async () => {
    const chain = new PayerChain();
    const ledger = openDomain(":memory:", payoutDomain("bd"));
    const prepare = preparer(chain, ledger, PROGRAMS.bd, statement("bd", [[BD1, SOL]]));
    const dry = await prepare(true);
    chain.multisigTransfer(OPS, 2n * SOL, "brot-funding:bd:1", STRANGER);
    chain.balances.set(OPS, { lamports: 2n * SOL });
    await expect(prepare(false, planDigest(dry.plan))).rejects.toThrow("the multisig sent 0.000000000 SOL");
    const kept = ledger.db.query("SELECT sender, accepted, asset FROM funding_landings").all();
    expect(kept).toEqual([{ sender: STRANGER, accepted: 0, asset: "sol" }]);
    expect(fundedFor(ledger, 1)).toBe(0n);
  });

  test("a payout sent by hand under a malformed memo of the program still counts as paid, with a note", async () => {
    const chain = new PayerChain();
    chain.balances.set(OPS, { lamports: 10n * SOL });
    const ledger = openDomain(":memory:", payoutDomain("bd"));
    chain.transfer(OPS, BD1, SOL, "brot-bd:one");
    const rec = await record(chain, ledger);
    expect(rec.scan.recorded.map((r) => [r.landing.batch, r.note])).toEqual([
      [0, "irregular: 1 line memo(s), 1 payout(s)"],
    ]);
    const p = await preparer(chain, ledger, PROGRAMS.bd, statement("bd", [[BD1, SOL + SOL / 4n]]))(true);
    expect(p.plan.send.map((l) => l.amount)).toEqual([SOL / 4n]);
  });

  test("no cap: a line is paid in full, and a statement of another program is refused", async () => {
    const chain = new PayerChain();
    const huge = 10_000n * SOL;
    const ledger = openDomain(":memory:", payoutDomain("seeder-rebate"));
    const earned = statement("seeder-rebate", [[BD1, huge]]);
    const p = await preparer(chain, ledger, PROGRAMS["seeder-rebate"], earned)(true);
    expect(p.plan.send.map((l) => l.amount)).toEqual([huge]);
    expect(() => parseEarned(JSON.stringify({ ...earned, program: "bd" }), "seeder-rebate")).toThrow(
      "a statement of the bd program",
    );
    expect(() =>
      parseEarned(JSON.stringify({ ...earned, lines: [...earned.lines, ...earned.lines] }), "seeder-rebate"),
    ).toThrow("each wallet once");
    // Sprint 32: a statement computed from another cluster's indexer (devnet's genesis hash here) plans nothing.
    const devnet = { ...earned, genesis: "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG" };
    const refused = preparer(chain, ledger, PROGRAMS["seeder-rebate"], devnet)(true);
    await expect(refused).rejects.toThrow("another cluster's");
    const fork = { ...earned, genesis: `fork:${earned.genesis}` }; // a fork's statement, on an RPC that is no fork
    await expect(preparer(chain, ledger, PROGRAMS["seeder-rebate"], fork)(true)).rejects.toThrow("another cluster's");
  });

  test("a voucher batch: one voucher per baker at a fresh nonce, its plan, landed from VoucherLoaded", async () => {
    const chain = new PayerChain();
    const ledger = openDomain(":memory:", payoutDomain("vouchers"));
    const prepare = preparer(
      chain,
      ledger,
      PROGRAMS.vouchers,
      statement("vouchers", [[BAKER, 13_000_000n]]),
      AUTHORITY,
    );
    const dry = await prepare(true);
    const voucherRent = (128n + 96n) * 6_960n;
    expect(dry.plan.needed).toBe(13_000_000n + FEE_PER_LINE + voucherRent);
    chain.multisigTransfer(AUTHORITY, dry.plan.funding.requested, "brot-funding:vouchers:1");
    chain.balances.set(AUTHORITY, { lamports: dry.plan.funding.requested });
    const p = await prepare(false, planDigest(dry.plan));
    const [N1, N2, pda] = [1n << 20n, 2n << 20n, await voucherAddress(address(BAKER), 1n << 20n)];
    expect(p.plan.send.map((l) => [l.wallet, l.nonce, l.voucher])).toEqual([[BAKER, N1, pda]]);
    const file = JSON.parse(p.file!.text) as { lines: { memo: string; nonce: string }[] };
    expect(file.lines[0]).toMatchObject({ memo: "brot-voucher:1:1", nonce: N1.toString(), voucher: pda });
    chain.voucherLoad(AUTHORITY, BAKER, pda, 13_000_000n, N1, "brot-voucher:1:1");
    const rec = await record(chain, ledger, PROGRAMS.vouchers, AUTHORITY);
    expect(rec.scan.recorded.map((r) => [r.landing.wallet, r.landing.nonce, r.note])).toEqual([[BAKER, N1, null]]);
    expect(publicReport(ledger, PROGRAMS.vouchers, 1)).toContain("Paid\n1 voucher(s), 0.013000000 SOL\n");
    const later = statement("vouchers", [[BAKER, 26_000_000n]]);
    const next = await preparer(chain, ledger, PROGRAMS.vouchers, later, AUTHORITY)(true);
    expect(next.plan.send.map((l) => [l.amount, l.nonce])).toEqual([[13_000_000n, N2]]);
  });
});

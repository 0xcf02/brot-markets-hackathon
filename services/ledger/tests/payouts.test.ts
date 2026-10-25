/**
 * Purpose: the weekly payout pipeline (Sprint 31; spec 1.0 §9.4; flows §3.13, §3.14), no cluster: a BD batch from its
 *          statement, approved by a dry run that names the funding (the batch's total and a small reserve, only what the
 *          operations wallet lacks), refused until the multisig's funding lands under `brot-funding:bd:<batch>` (seen
 *          inside the multisig's own instruction), then written with its signing file (the program's memo, the cluster,
 *          the balance guard); the lines paid, recorded by memo, reported in public with the funding; nothing owed twice;
 *          another program's memo never read as this one's; a line paid in full whatever its size (no cap, §9.4); and
 *          a voucher batch: one voucher per baker at a fresh nonce, its JSON file, landed from the `VoucherLoaded` event.
 * Version: 0.0.1
 * Sprint:  31 (the payout pipeline)
 */
import { describe, expect, test } from "bun:test";
import { address } from "@solana/kit";
import { voucherAddress } from "@brot/sdk/read";

import { payoutDomain } from "../src/domains";
import { parseEarned, type EarnedFile } from "../src/payouts/earned";
import { fundedFor, paidByWallet } from "../src/payouts/ledger";
import { PROGRAMS } from "../src/payouts/programs";
import { publicReport } from "../src/payouts/report";
import { prepareBatch, recordPayouts } from "../src/payouts/routine";
import { openDomain } from "../src/store";
import { simulationCheck } from "../../../scripts/referral/simulate";
import { AT, AUTHORITY, OPS, PayerChain, SOL } from "./kit";

const [BD1, BD2, BAKER] = [AT("a"), AT("b"), AT("c")];
const statement = (program: EarnedFile["program"], lines: [string, bigint][]): EarnedFile =>
  parseEarned(
    JSON.stringify({
      program,
      statement: "2027-W03",
      as_of_slot: "900",
      lines: lines.map(([wallet, e]) => ({ wallet, earned: `${e}`, components: { band: `${e}` } })),
    }),
    program,
  );
const RENT = 128n * 6_960n;

describe("the payout pipeline", () => {
  test("a BD batch: dry run and funding, written once funded, paid, recorded, reported, never owed twice", async () => {
    const chain = new PayerChain();
    const ledger = openDomain(":memory:", payoutDomain("bd"));
    const earned = statement("bd", [
      [BD1, 3n * SOL],
      [BD2, SOL / 2n],
    ]);
    const prepare = (dryRun: boolean) =>
      prepareBatch({
        rpc: chain.rpc(),
        ledger,
        program: PROGRAMS.bd,
        earned,
        payer: OPS,
        dryRun,
        now: 1,
        canCredit: simulationCheck(chain.rpc(), OPS),
      });
    const dry = await prepare(true);
    const needed = 3n * SOL + SOL / 2n + 2n * 5_000n + RENT;
    expect(dry.plan.funding).toMatchObject({ memo: "brot-funding:bd:1", total: 3_500_000_000n, requested: needed });
    expect(dry.summary).toContain("the multisig sends 3.500900880 SOL, with the memo brot-funding:bd:1");
    await expect(prepare(false)).rejects.toThrow(
      "ask the multisig for 3.500900880 SOL under the memo brot-funding:bd:1",
    );
    chain.multisigTransfer(OPS, needed, "brot-funding:bd:1");
    chain.balances.set(OPS, { lamports: needed });
    const real = await prepare(false);
    expect([real.written, real.plan.checked, real.scan.fundings.length]).toEqual([true, true, 1]);
    expect(fundedFor(ledger, 1)).toBe(needed);
    const script = real.file!.text;
    for (const part of ["brot-bd:$BATCH:$1", `NEEDED=${needed}`, "GENESIS=", "send 1 ", "send 2 "])
      expect(script).toContain(part);
    chain.transfer(OPS, BD1, 3n * SOL, "brot-bd:1:1");
    chain.transfer(OPS, BD2, SOL / 2n, "brot-bd:1:2");
    chain.transfer(OPS, BD2, SOL, "brot-sponsor-bd:1:2"); // another program's line: never this ledger's
    const rec = await recordPayouts({ rpc: chain.rpc(), ledger, program: PROGRAMS.bd, payer: OPS });
    expect(rec.scan.recorded.map((r) => [r.landing.wallet, r.note])).toEqual([
      [BD1, null],
      [BD2, null],
    ]);
    expect([...paidByWallet(ledger)]).toEqual([
      [BD1, 3n * SOL],
      [BD2, SOL / 2n],
    ]);
    const report = publicReport(ledger, PROGRAMS.bd, 1);
    expect(report).toContain(`${BD1} 3.000000000`);
    expect(report).toContain("received 3.500900880 under brot-funding:bd:1");
    expect(report).not.toContain("band");
    const again = await prepare(true);
    expect([again.plan.send.length, again.plan.funding.requested]).toEqual([0, 0n]);
  });

  test("a payout sent by hand under a malformed memo of the program still counts as paid, with a note", async () => {
    const chain = new PayerChain();
    chain.balances.set(OPS, { lamports: 10n * SOL });
    const ledger = openDomain(":memory:", payoutDomain("bd"));
    chain.transfer(OPS, BD1, SOL, "brot-bd:one");
    const rec = await recordPayouts({ rpc: chain.rpc(), ledger, program: PROGRAMS.bd, payer: OPS });
    const notes = rec.scan.recorded.map((r) => [r.landing.batch, r.note]);
    expect(notes).toEqual([[0, "irregular: 1 line memo(s), 1 payout(s)"]]);
    const earned = statement("bd", [[BD1, SOL + SOL / 4n]]);
    const p = await prepareBatch({
      rpc: chain.rpc(),
      ledger,
      program: PROGRAMS.bd,
      earned,
      payer: OPS,
      dryRun: true,
      now: 1,
    });
    expect(p.plan.send.map((l) => l.amount)).toEqual([SOL / 4n]);
  });

  test("no cap: a line is paid in full, and a statement of another program is refused", async () => {
    const chain = new PayerChain();
    const huge = 10_000n * SOL;
    chain.balances.set(OPS, { lamports: huge + SOL });
    const ledger = openDomain(":memory:", payoutDomain("seeder-rebate"));
    const earned = statement("seeder-rebate", [[BD1, huge]]);
    const p = await prepareBatch({
      rpc: chain.rpc(),
      ledger,
      program: PROGRAMS["seeder-rebate"],
      earned,
      payer: OPS,
      dryRun: false,
      now: 1,
    });
    expect(p.plan.send.map((l) => l.amount)).toEqual([huge]);
    expect(() => parseEarned(JSON.stringify({ ...earned, program: "bd" }), "seeder-rebate")).toThrow(
      "a statement of the bd program",
    );
    expect(() =>
      parseEarned(JSON.stringify({ ...earned, lines: [...earned.lines, ...earned.lines] }), "seeder-rebate"),
    ).toThrow("each wallet once");
  });

  test("a voucher batch: one voucher per baker at a fresh nonce, its JSON file, landed from VoucherLoaded", async () => {
    const chain = new PayerChain();
    chain.balances.set(AUTHORITY, { lamports: 5n * SOL });
    const ledger = openDomain(":memory:", payoutDomain("vouchers"));
    const earned = statement("vouchers", [[BAKER, 13_000_000n]]);
    const p = await prepareBatch({
      rpc: chain.rpc(),
      ledger,
      program: PROGRAMS.vouchers,
      earned,
      payer: AUTHORITY,
      dryRun: false,
      now: 1,
    });
    const pda = await voucherAddress(address(BAKER), 1n);
    expect(p.plan.send.map((l) => [l.wallet, l.nonce, l.voucher])).toEqual([[BAKER, 1n, pda]]);
    expect(p.plan.needed).toBe(13_000_000n + 5_000n + (128n + 96n) * 6_960n + RENT);
    const file = JSON.parse(p.file!.text) as { lines: { memo: string; nonce: string }[] };
    expect(file.lines).toEqual([expect.objectContaining({ memo: "brot-voucher:1:1", nonce: "1", voucher: pda })]);
    chain.voucherLoad(AUTHORITY, BAKER, pda, 13_000_000n, 1n, "brot-voucher:1:1");
    const rec = await recordPayouts({ rpc: chain.rpc(), ledger, program: PROGRAMS.vouchers, payer: AUTHORITY });
    expect(rec.scan.recorded.map((r) => [r.landing.wallet, r.landing.nonce, r.note])).toEqual([[BAKER, 1n, null]]);
    const next = await prepareBatch({
      ...{ rpc: chain.rpc(), ledger, program: PROGRAMS.vouchers, payer: AUTHORITY, dryRun: true, now: 2 },
      earned: statement("vouchers", [[BAKER, 26_000_000n]]),
    });
    expect(next.plan.send.map((l) => [l.amount, l.nonce])).toEqual([[13_000_000n, 2n]]);
  });
});

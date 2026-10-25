/**
 * Purpose: the payout commands on files (Sprint 31; scripts/payouts/), no cluster: a dry run prints the batch and its
 *          funding and writes nothing; `--new-ledger` is needed to start a ledger and refused over one; the real prepare,
 *          once the payer is funded, writes the summary (0640) and the signing file (0750) and refuses an `--out` that
 *          already holds them; record books the lines by memo; the report is a new public file (0644) with wallets and
 *          amounts only; a statement of another program, a missing flag or a bad payer is refused by name.
 * Version: 0.0.1
 * Sprint:  31 (the payout pipeline)
 */
import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { prepareCommand } from "../../../scripts/payouts/prepare";
import { recordCommand } from "../../../scripts/payouts/record";
import { reportCommand } from "../../../scripts/payouts/report";
import { priceAddCommand } from "../../../scripts/ledger/price-add";
import { PRICES } from "../src/domains";
import { openDomain } from "../src/store";
import { AT, OPS, PayerChain, SOL } from "./kit";

const dir = mkdtempSync(join(tmpdir(), "brot-payouts-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const [BD1, ledger, out, statement] = [AT("a"), join(dir, "payouts-bd.sqlite"), join(dir, "out"), join(dir, "bd.json")];
writeFileSync(
  statement,
  JSON.stringify({ program: "bd", statement: "2027-01", as_of_slot: "5", lines: [{ wallet: BD1, earned: `${SOL}` }] }),
);
const chain = new PayerChain();
const rpcOf = () => chain.rpc();
const base = ["--program", "bd", "--ledger", ledger, "--payer", OPS, "--statement", statement];
const mode = (path: string) => statSync(path).mode & 0o777;

describe("the payout commands", () => {
  test("dry run, then the real batch once funded, its files, the record and the public report", async () => {
    const dry = await prepareCommand([...base, "--dry-run", "--new-ledger"], {}, rpcOf);
    expect(dry).toContain("(dry run: nothing written)");
    expect(dry).toContain("with the memo brot-funding:bd:1");
    expect(existsSync(ledger)).toBe(false);
    await expect(prepareCommand([...base, "--out", out], {}, rpcOf)).rejects.toThrow("--new-ledger starts one");
    chain.balances.set(OPS, { lamports: 2n * SOL });
    const real = await prepareCommand([...base, "--out", out, "--new-ledger"], {}, rpcOf);
    expect(real).toContain("Written:");
    expect(mode(join(out, "bd-batch-1.txt"))).toBe(0o640);
    expect(mode(join(out, "bd-batch-1.sh"))).toBe(0o750);
    expect(readFileSync(join(out, "bd-batch-1.sh"), "utf8")).toContain(`send 1 ${BD1} 1.000000000`);
    await expect(prepareCommand([...base, "--new-ledger", "--out", out], {}, rpcOf)).rejects.toThrow(
      "the ledger exists",
    );
    chain.transfer(OPS, BD1, SOL, "brot-bd:1:1");
    expect(await recordCommand(["--program", "bd", "--ledger", ledger, "--payer", OPS], {}, rpcOf)).toContain(
      "Batch 1: 1 landed.",
    );
    const report = join(dir, "bd-report-1.txt");
    await reportCommand(["--program", "bd", "--ledger", ledger, "--batch", "1", "--out", report]);
    expect(mode(report)).toBe(0o644);
    expect(readFileSync(report, "utf8")).toContain(`Paid\n${BD1} 1.000000000\n`);
  });

  test("a person's price for a gap: added with its source, note and name; a bad flag refused", async () => {
    const prices = join(dir, "prices.sqlite");
    openDomain(prices, PRICES).close();
    const args = ["--ledger", prices, "--publish-time", "1800000000", "--price", "15000000000", "--exponent", "-8"];
    const more = ["--source", "an exchange's close", "--note", "the recorder was down", "--by", "cto"];
    expect(await priceAddCommand([...args, ...more], () => 9)).toContain("Added a manual price at 1800000000");
    await expect(priceAddCommand([...args.slice(0, 5), "15.2", ...args.slice(6), ...more])).rejects.toThrow(
      "whole number",
    );
    await expect(priceAddCommand(args)).rejects.toThrow("--source is required");
  });

  test("a statement of another program, a missing flag, a bad payer: refused by name", async () => {
    await expect(prepareCommand(["--program", "vouchers", ...base.slice(2), "--dry-run"], {}, rpcOf)).rejects.toThrow(
      "a statement of the bd program",
    );
    await expect(prepareCommand(["--program", "lottery", ...base.slice(2), "--dry-run"], {}, rpcOf)).rejects.toThrow(
      "no payout program lottery",
    );
    await expect(prepareCommand(base.slice(0, 4), {}, rpcOf)).rejects.toThrow("--payer is required");
    await expect(
      prepareCommand([...base.slice(0, 5), "nope", ...base.slice(6), "--dry-run"], {}, rpcOf),
    ).rejects.toThrow("--payer is not an address");
    await expect(prepareCommand([...base, "--dry-run"], {})).rejects.toThrow("set PAYOUTS_RPC_URL_FILE");
  });
});

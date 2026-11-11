/**
 * Purpose: the payout and price commands on files (Sprint 31; scripts/payouts/, scripts/ledger/), no cluster: a dry run
 *          prints the batch, its funding and the lines' digest and writes nothing; `--new-ledger` is needed to start a
 *          ledger and refused over one; the real prepare, once the multisig vault funded it, needs that digest
 *          (`--approved`) and writes the summary and the plan (JSON) new, each with mode 0600 in a 0700 `--out`, and
 *          refuses an `--out` that already holds them; record books the lines by memo and counts the vault's funding
 *          only (`--multisig`); the report is a new file with mode 0600, wallets and amounts only; a ledger not named
 *          for its program, a statement of another program, a missing flag or a bad payer is refused by name. A person's
 *          price: the operator id as `--by`, the exponent the feed's. The Hermes backfill on a fake source: the gaps
 *          filled, the covered times skipped, the key from the environment only.
 * Version: 0.1.0 (the fix round)
 * Sprint:  31 (the payout pipeline)
 */
import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { priceAddCommand } from "../../../scripts/ledger/price-add";
import { priceBackfillCommand } from "../../../scripts/ledger/price-backfill";
import { prepareCommand, usdcMintOf } from "../../../scripts/payouts/prepare";
import { PROGRAMS } from "../src/payouts/programs";
import { recordCommand } from "../../../scripts/payouts/record";
import { reportCommand } from "../../../scripts/payouts/report";
import { PRICES } from "../src/domains";
import { storePrice } from "../src/prices/recorder";
import type { PriceSource } from "../src/prices/sources";
import { openDomain } from "../src/store";
import { AT, GENESIS, MINT, MULTISIG, OPS, PayerChain, SOL } from "./kit";
import { RENT, usdcChain } from "./payout-kit";

const dir = mkdtempSync(join(tmpdir(), "brot-payouts-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const [BD1, ledger, out, statement] = [AT("a"), join(dir, "payouts-bd.sqlite"), join(dir, "out"), join(dir, "bd.json")];
writeFileSync(
  statement,
  JSON.stringify({
    program: "bd",
    statement: "2027-01",
    genesis: GENESIS,
    as_of_slot: "5",
    lines: [{ wallet: BD1, earned: `${SOL}` }],
  }),
);
const chain = new PayerChain();
const rpcOf = () => chain.rpc();
const env = { PAYOUTS_USDC_MINT: MINT };
const base = ["--program", "bd", "--ledger", ledger, "--payer", OPS, "--multisig", MULTISIG, "--statement", statement];
const mode = (path: string) => statSync(path).mode & 0o777;

describe("the payout commands", () => {
  test("dry run, then the approved batch once funded, its files 0600, the record and the report", async () => {
    const dry = await prepareCommand([...base, "--dry-run", "--new-ledger"], env, rpcOf);
    expect(dry).toContain("(dry run: nothing written)");
    expect(dry).toContain("with the memo brot-funding:bd:1");
    const digest = /Lines' digest, to approve: ([0-9a-f]{64})/.exec(dry)![1]!;
    expect(existsSync(ledger)).toBe(false);
    await expect(prepareCommand([...base, "--approved", digest, "--out", out], env, rpcOf)).rejects.toThrow(
      "--new-ledger starts one",
    );
    await expect(prepareCommand([...base, "--out", out, "--new-ledger"], env, rpcOf)).rejects.toThrow(
      "--approved is required",
    );
    chain.multisigTransfer(OPS, SOL + 5_000n + RENT, "brot-funding:bd:1");
    chain.balances.set(OPS, { lamports: SOL + 5_000n + RENT });
    const real = await prepareCommand([...base, "--approved", digest, "--out", out, "--new-ledger"], env, rpcOf);
    expect(real).toContain("Written (mode 0600):");
    expect([mode(out), mode(join(out, "bd-batch-1.txt")), mode(join(out, "bd-batch-1.json"))]).toEqual([
      0o700, 0o600, 0o600,
    ]);
    expect(JSON.parse(readFileSync(join(out, "bd-batch-1.json"), "utf8")).lines[0]).toMatchObject({
      wallet: BD1,
      memo: "brot-bd:1:1",
    });
    await expect(
      prepareCommand([...base, "--new-ledger", "--approved", digest, "--out", out], env, rpcOf),
    ).rejects.toThrow("the ledger exists");
    chain.transfer(OPS, BD1, SOL, "brot-bd:1:1");
    const rec = ["--program", "bd", "--ledger", ledger, "--payer", OPS, "--multisig", MULTISIG];
    expect(await recordCommand(rec, env, rpcOf)).toContain("Batch 1: 1 landed.");
    const report = join(dir, "bd-report-1.txt");
    await reportCommand(["--program", "bd", "--ledger", ledger, "--batch", "1", "--out", report]);
    expect(mode(report)).toBe(0o600);
    expect(readFileSync(report, "utf8")).toContain(`Paid\n${BD1} 1.000000000 SOL\n`);
  });

  test("the sponsor's BD owed in USDC: the command gets the mint, so the batch plans its USDC line (2026-11-11)", async () => {
    const { chain: usdc } = await usdcChain();
    const st = join(dir, "sponsor-bd.json");
    const lines = [{ wallet: BD1, earned: `${SOL}`, earned_usdc: "75000000" }]; // SOL and USDC owed together
    writeFileSync(
      st,
      JSON.stringify({ program: "sponsor-bd", statement: "2027-01", genesis: GENESIS, as_of_slot: "5", lines }),
    );
    const args = ["--program", "sponsor-bd", "--ledger", join(dir, "payouts-sponsor-bd.sqlite"), "--payer", OPS];
    const dry = await prepareCommand(
      [...args, "--multisig", MULTISIG, "--statement", st, "--dry-run", "--new-ledger"],
      env,
      () => usdc.rpc(),
    );
    expect(dry).toContain("75.000000 USDC");
    expect(dry).toContain(`${BD1}  1.000000000 SOL`);
    // `record` reads the same mint, so it books the USDC lines `prepare` planned (the reviews).
    expect(await usdcMintOf(usdc.rpc(), PROGRAMS["sponsor-bd"], env)).toBe(MINT);
    expect(await usdcMintOf(usdc.rpc(), PROGRAMS["seeder-rebate"], env)).toBeNull();
  });

  test("a ledger not named for its program, another program's statement, a missing flag, a bad payer: refused", async () => {
    const other = ["--ledger", join(dir, "ledger.sqlite"), ...base.slice(4)];
    await expect(prepareCommand(["--program", "bd", ...other, "--dry-run"], env, rpcOf)).rejects.toThrow(
      "the program's own file, payouts-bd.sqlite",
    );
    const sponsor = ["--program", "sponsor-bd", "--ledger", join(dir, "payouts-sponsor-bd.sqlite"), ...base.slice(4)];
    await expect(prepareCommand([...sponsor, "--dry-run"], env, rpcOf)).rejects.toThrow(
      "a statement of the bd program",
    );
    await expect(prepareCommand(["--program", "lottery", ...base.slice(2), "--dry-run"], env, rpcOf)).rejects.toThrow(
      "no payout program lottery",
    );
    await expect(prepareCommand(base.slice(0, 4), env, rpcOf)).rejects.toThrow("--payer is required");
    await expect(
      prepareCommand([...base.slice(0, 6), "--statement", statement, "--dry-run"], env, rpcOf),
    ).rejects.toThrow("--multisig is required");
    await expect(
      prepareCommand([...base.slice(0, 5), "nope", ...base.slice(6), "--dry-run"], env, rpcOf),
    ).rejects.toThrow("--payer is not an address");
    await expect(prepareCommand([...base, "--dry-run"], {})).rejects.toThrow("set PAYOUTS_RPC_URL_FILE");
    await expect(prepareCommand([...base, "--dry-run"], { PAYOUTS_RPC_URL: "http://rpc.test/" })).rejects.toThrow(
      "must be an https:// URL",
    );
  });

  test("a person's price for a gap: the operator id, the feed's exponent, bounded; a bad flag refused", async () => {
    const prices = join(dir, "prices.sqlite");
    const store = openDomain(prices, PRICES);
    storePrice(
      store,
      { publishTime: 1_799_999_000n, price: 15_000_000_000n, conf: 1n, exponent: -8, postedSlot: 1n, source: "chain" },
      0,
    );
    store.close();
    const args = ["--ledger", prices, "--publish-time", "1800000000", "--price", "15100000000"];
    const more = ["--source", "an exchange's close", "--note", "the recorder was down", "--by", "role:cto"];
    expect(await priceAddCommand([...args, ...more], () => 1_800_000_100)).toContain("× 10^-8 USD per SOL");
    await expect(priceAddCommand([...args.slice(0, 5), "15.2", ...more])).rejects.toThrow("whole number");
    await expect(priceAddCommand([...args, ...more.slice(0, 4), "--by", "Ronaldo"])).rejects.toThrow(
      "--by must be role:",
    );
    await expect(priceAddCommand([...args, "--exponent", "-6", ...more])).rejects.toThrow(
      "unknown or incomplete argument",
    );
    await expect(priceAddCommand(args)).rejects.toThrow("--by is required");
  });

  test("the Hermes backfill: each gap asked once, a covered time skipped; the key never a flag", async () => {
    const prices = join(dir, "prices-backfill.sqlite");
    const store = openDomain(prices, PRICES);
    storePrice(
      store,
      { publishTime: 1_800_000_000n, price: 15_000_000_000n, conf: 1n, exponent: -8, postedSlot: 1n, source: "chain" },
      0,
    );
    store.close();
    const asked: bigint[] = [];
    const source: PriceSource = {
      name: "hermes",
      latest: async () => {
        throw new Error("not used");
      },
      at: async (t) => (
        asked.push(t),
        { publishTime: t, price: 15_000_000_000n, conf: 1n, exponent: -8, postedSlot: null, source: "hermes" }
      ),
    };
    const argv = ["--ledger", prices, "--from", "1800000000", "--to", "1800000240", "--step", "60"];
    expect(await priceBackfillCommand(argv, {}, () => source)).toContain(
      "Asked Hermes for 2 time(s); wrote 2 price(s); 3 time(s)",
    );
    expect(asked).toEqual([1_800_000_120n, 1_800_000_240n]); // 180 is within a step of the price 120 brought
    await expect(priceBackfillCommand(argv, {})).rejects.toThrow("LEDGER_HERMES_API_KEY is not set");
    await expect(priceBackfillCommand([...argv, "--key", "k"], {}, () => source)).rejects.toThrow(
      "unknown or incomplete argument",
    );
  });
});

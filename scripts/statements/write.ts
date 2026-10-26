/**
 * Purpose: a payout program's weekly statement (Sprint 32; spec 1.0 §9.3, §9.4; flows §3.14's first step), run on the
 *          server as the ledger's user before `scripts/payouts/prepare.ts`: it reads the indexer's file (refused when
 *          incomplete), the price ledger, the BD and sponsor registries and the Crumbs ledger, computes the program's
 *          statement (the BDs' commissions, referral and fixed pay; the sponsor's BD; the seeders' rebate; the
 *          vouchers), and writes two new files in --out, mode 0600: `<program>-statement-<slot>.json`, the pipeline's
 *          input (each wallet with everything it earned so far), and `<program>-detail-<slot>.json`, every campaign,
 *          month, prize, rebate or voucher behind each lamport with the rule that made it and what is held and why,
 *          for the signer and an auditor to recompute from the chain. Its summary names the statement, its slot and
 *          its totals; a voucher statement's never names a baker (their lines would tell their Crumbs). Reads no RPC,
 *          holds no key and signs nothing; writes only those two files.
 * Version: 0.0.1
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 *
 * Run: bun scripts/statements/write.ts --program <bd|sponsor-bd|seeder-rebate|vouchers> \
 *        --indexer <indexer.sqlite> --data-dir <the ledger's data directory> --out <dir>
 */
import { bdRegistryOf } from "../../services/ledger/src/bd/registry";
import { sponsorBdStatement } from "../../services/ledger/src/bd/sponsor-bd";
import { sponsorRegistryOf } from "../../services/ledger/src/bd/sponsors";
import { bdStatement } from "../../services/ledger/src/bd/statement";
import { voucherStatement } from "../../services/ledger/src/crumbs/vouchers";
import type { EarnedFile } from "../../services/ledger/src/payouts/earned";
import { programOf, solOf } from "../../services/ledger/src/payouts/programs";
import { usdcOf } from "../../services/ledger/src/payouts/usdc";
import { seederRebateStatement } from "../../services/ledger/src/seeders/rebate";
import * as C from "./common";

/** The statement of `program` and its detail, from the opened inputs. */
function compute(program: string, i: ReturnType<typeof C.openInputs>): { file: EarnedFile; detail: object } {
  const base = { indexer: i.indexer, asOf: i.asOf };
  if (program === "bd") {
    const s = bdStatement({ ...base, prices: i.prices, params: i.params, registry: bdRegistryOf(i.bd) });
    return { file: s.file, detail: { months: s.months, campaigns: s.campaigns, held: s.held, waiting: s.waiting } };
  }
  if (program === "sponsor-bd") {
    const s = sponsorBdStatement({ ...base, bds: bdRegistryOf(i.bd), sponsors: sponsorRegistryOf(i.sponsors) });
    return { file: s.file, detail: { prizes: s.lines, held: s.held } };
  }
  if (program === "seeder-rebate") {
    const s = seederRebateStatement(base);
    return { file: s.file, detail: { rebates: s.lines, held: s.held } };
  }
  const s = voucherStatement({ ...base, crumbs: i.crumbs });
  return { file: s.file, detail: { redemptions: s.redemptions, reissues: s.reissues, held: s.held } };
}

export async function writeCommand(argv: readonly string[]): Promise<string> {
  const flags = C.parseFlags(argv, ["program", "indexer", "data-dir", "out"], []);
  const program = programOf(C.need(flags, "program")).name;
  const out = C.need(flags, "out");
  const inputs = C.openInputs(flags);
  try {
    const { file, detail } = compute(program, inputs);
    const slot = inputs.asOf.slot.toString();
    const held = (detail as { held: unknown[] }).held.length;
    const paths = C.writeFiles(out, [
      { name: `${program}-statement-${slot}.json`, text: C.jsonText(file) },
      {
        name: `${program}-detail-${slot}.json`,
        text: C.jsonText({ statement: file.statement, as_of_slot: slot, chain_time: inputs.asOf.chainTime, ...detail }),
      },
    ]);
    const sol = file.lines.reduce((t, l) => t + BigInt(l.earned), 0n);
    const usdc = file.lines.reduce((t, l) => t + BigInt(l.earned_usdc ?? "0"), 0n);
    return [
      `Statement ${file.statement} (${program}), as of slot ${slot}.`,
      `Wallets: ${file.lines.length}; earned so far: ${solOf(sol)} SOL${usdc > 0n ? ` and ${usdcOf(usdc)} USDC` : ""}.`,
      `Held: ${held} (the detail file names each and why). No payout is made here: prepare reads the statement.`,
      `Written (mode 0600): ${paths.join(", ")}`,
      "",
    ].join("\n");
  } finally {
    inputs.close();
  }
}

if (import.meta.main) await C.runCommand(() => writeCommand(process.argv.slice(2)));

/**
 * Purpose: a payout program's weekly statement (Sprint 32; spec 1.0 §9.3, §9.4; flows §3.14's first step), run on the
 *          server as the ledger's user before `scripts/payouts/prepare.ts`: it reads the indexer's file (refused when
 *          incomplete, in one read transaction), the price ledger, the BD and sponsor registries and the Crumbs ledger,
 *          computes the program's statement (the BDs' commissions, referral and fixed pay; the sponsor's BD; the
 *          seeders' rebate; the vouchers), and writes two new files in --out, mode 0600: `<program>-statement-<slot>.json`,
 *          the pipeline's input (each wallet with everything it earned so far), and `<program>-detail-<slot>.json`, every
 *          campaign, month, prize, rebate or voucher behind each lamport with the rule that made it and what is held and
 *          why, for the signer and an auditor to recompute from the chain. With `--bd <id>` (the bd program only), one
 *          file instead, `bd-detail-<id>-<slot>.json`, that BD's own months, campaigns, referrals and held lines, to
 *          send to that BD alone (the privacy review: no BD reads another's). Its summary names the statement, its slot
 *          and its totals; a voucher statement's never names a baker (their lines would tell their Crumbs). Reads no
 *          RPC, holds no key and signs nothing; writes only those files. An item of a USDC campaign held by the sponsor's
 *          BD, the rebate or the vouchers raises `ledger_usdc_held` on the journal and is named in the summary (RT-1).
 * Version: 0.2.1 (RT-1: `ledger_usdc_held`; 0.2.0, the second review: `--cluster`, the statement's genesis hash)
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 *
 * Run: bun scripts/statements/write.ts --program <bd|sponsor-bd|seeder-rebate|vouchers> \
 *        --cluster <devnet|mainnet|local> --indexer <indexer.sqlite> --data-dir <the ledger's data directory> \
 *        --out <dir> [--bd <bd-n>]
 */
import { BD_ID, bdRegistryOf } from "../../services/ledger/src/bd/registry";
import { sponsorBdStatement } from "../../services/ledger/src/bd/sponsor-bd";
import { sponsorRegistryOf } from "../../services/ledger/src/bd/sponsors";
import { bdStatement, forBd } from "../../services/ledger/src/bd/statement";
import { voucherStatement } from "../../services/ledger/src/crumbs/vouchers";
import type { EarnedFile } from "../../services/ledger/src/payouts/earned";
import { programOf, solOf } from "../../services/ledger/src/payouts/programs";
import { usdcOf } from "../../services/ledger/src/payouts/usdc";
import type { ValuationParams } from "../../services/ledger/src/prices/valuation";
import { createAlerter } from "../../services/keeper/src/alert";
import { seederRebateStatement } from "../../services/ledger/src/seeders/rebate";
import type { AsOf } from "../../services/ledger/src/statements/facts";
import { usdcHeldCount } from "../../services/ledger/src/statements/usdc-held";
import * as C from "./common";

type Inputs = ReturnType<typeof C.openInputs>;
type Computed = { file: EarnedFile; detail: { held: readonly unknown[]; [part: string]: unknown } };

/** The statement of `program` and its detail (`bd`'s alone when named), from the opened inputs and one snapshot. */
function compute(program: string, i: Inputs, s: { asOf: AsOf; params: ValuationParams }, bd: string | null): Computed {
  const base = { indexer: i.indexer, asOf: s.asOf };
  if (program === "bd") {
    const registry = bdRegistryOf(i.bd);
    if (bd !== null && !registry.bds.has(bd)) throw new C.UsageError(`--bd ${bd} is not in the BD registry`);
    const b = bdStatement({ ...base, prices: i.prices, params: s.params, registry });
    if (bd !== null) return { file: b.file, detail: { bd, ...forBd(b, bd) } };
    return { file: b.file, detail: { months: b.months, campaigns: b.campaigns, held: b.held, waiting: b.waiting } };
  }
  if (program === "sponsor-bd") {
    const b = sponsorBdStatement({ ...base, bds: bdRegistryOf(i.bd), sponsors: sponsorRegistryOf(i.sponsors) });
    return { file: b.file, detail: { prizes: b.lines, held: b.held } };
  }
  if (program === "seeder-rebate") {
    const b = seederRebateStatement(base);
    return { file: b.file, detail: { rebates: b.lines, held: b.held } };
  }
  const b = voucherStatement({ ...base, crumbs: i.crumbs });
  return { file: b.file, detail: { placements: b.placements, reissues: b.reissues, held: b.held } };
}

export async function writeCommand(argv: readonly string[]): Promise<string> {
  const flags = C.parseFlags(argv, ["program", ...C.INPUT_FLAGS, "out", "bd"], []);
  const program = programOf(C.need(flags, "program")).name;
  const bd = typeof flags.bd === "string" ? flags.bd : null;
  if (bd !== null && (program !== "bd" || !BD_ID.test(bd)))
    throw new C.UsageError("--bd <bd-n> goes with --program bd only");
  const out = C.need(flags, "out");
  const inputs = C.openInputs(flags);
  try {
    const { file, detail, asOf } = inputs.snapshot((s) => ({ ...compute(program, inputs, s, bd), asOf: s.asOf }));
    const slot = asOf.slot.toString();
    const held = detail.held.length;
    // RT-1: a USDC item held rather than paid as lamports raises `ledger_usdc_held` (runbook ledger-usdc-held.md), on
    // stderr, apart from the summary: the journal's when the command runs as a unit, the operator's terminal by hand.
    const usdcHeld = usdcHeldCount(detail.held as { reason?: unknown }[]);
    const alerter = createAlerter({ emit: (line) => console.error(line) });
    if (usdcHeld > 0) alerter.alert("ledger_usdc_held", program, { held: usdcHeld });
    const detailText = C.jsonText({
      statement: file.statement,
      as_of_slot: slot,
      chain_time: asOf.chainTime,
      ...detail,
    });
    if (bd !== null) {
      const [path] = C.writeFiles(out, [{ name: `bd-detail-${bd}-${slot}.json`, text: detailText }]);
      return `Detail of ${bd} in statement ${file.statement}, as of slot ${slot}; held: ${held}. Written (mode 0600): ${path}\n`;
    }
    const paths = C.writeFiles(out, [
      { name: `${program}-statement-${slot}.json`, text: C.jsonText(file) },
      { name: `${program}-detail-${slot}.json`, text: detailText },
    ]);
    const sol = file.lines.reduce((t, l) => t + BigInt(l.earned), 0n);
    const usdc = file.lines.reduce((t, l) => t + BigInt(l.earned_usdc ?? "0"), 0n);
    return [
      `Statement ${file.statement} (${program}), as of slot ${slot}.`,
      `Wallets: ${file.lines.length}; earned so far: ${solOf(sol)} SOL${usdc > 0n ? ` and ${usdcOf(usdc)} USDC` : ""}.`,
      `Held: ${held} (the detail file names each and why). No payout is made here: prepare reads the statement.`,
      ...(usdcHeld > 0
        ? [
            `Of them, ${usdcHeld} of a USDC campaign or an unknown currency: never paid as lamports (ledger-usdc-held.md).`,
          ]
        : []),
      `Written (mode 0600): ${paths.join(", ")}`,
      "",
    ].join("\n");
  } finally {
    inputs.close();
  }
}

if (import.meta.main) await C.runCommand(() => writeCommand(process.argv.slice(2)));

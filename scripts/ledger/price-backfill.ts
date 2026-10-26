/**
 * Purpose: a person fills a gap of the price ledger from Hermes (Sprint 31, the fix round;
 *          services/ledger/src/prices/backfill.ts): for each time of `--from..--to` by `--step` seconds that no recorded
 *          price covers, Hermes's price at that time, stored with `source: hermes`. The key comes from the environment
 *          only (LEDGER_HERMES_API_KEY_FILE, or LEDGER_HERMES_API_KEY on a development machine; LEDGER_HERMES_URL, https
 *          only, overrides the service's URL), never a flag, and is never printed. Built to Hermes's documentation and
 *          tested on a fake fetch only: not run live with a key in Sprint 31. Writes the price ledger only.
 * Version: 0.1.0 (the fix round)
 * Sprint:  31 (the price ledger)
 *
 * Run (as the ledger's user): LEDGER_HERMES_API_KEY_FILE=<file> bun scripts/ledger/price-backfill.ts \
 *   --ledger <prices.sqlite> --from <unix seconds> --to <unix seconds> [--step <1-120, default 60>]
 */
import { hermesSettings } from "../../services/ledger/src/config";
import { PRICES } from "../../services/ledger/src/domains";
import { backfillPrices } from "../../services/ledger/src/prices/backfill";
import { hermesSource, type PriceSource } from "../../services/ledger/src/prices/sources";
import { openDomain } from "../../services/ledger/src/store";
import { existing, need, parseFlags, runCommand, UsageError, type Env } from "../payouts/common";

const seconds = (text: string, name: string) => {
  if (!/^\d{1,12}$/.test(text)) throw new UsageError(`--${name} must be Unix seconds`);
  return Number(text);
};

export async function priceBackfillCommand(
  argv: readonly string[],
  env: Env,
  sourceOf: (env: Env) => PriceSource = (e) => hermesSource(hermesSettings(e)),
): Promise<string> {
  const flags = parseFlags(argv, ["ledger", "from", "to", "step"], []);
  const [from, to] = [seconds(need(flags, "from"), "from"), seconds(need(flags, "to"), "to")];
  const step = typeof flags.step === "string" ? seconds(flags.step, "step") : 60;
  const path = existing(flags, "ledger");
  let source: PriceSource;
  try {
    source = sourceOf(env);
  } catch (caught) {
    throw new UsageError(caught instanceof Error ? caught.message : "the Hermes settings");
  }
  const ledger = openDomain(path, PRICES);
  try {
    const r = await backfillPrices(ledger, source, { from, to, step });
    return [
      `Asked Hermes for ${r.asked} time(s); wrote ${r.written} price(s); ${r.covered} time(s) already covered.`,
      ...(r.missing.length === 0
        ? []
        : [`Hermes had no price for ${r.missing.length} time(s): ${r.missing.join(", ")}`]),
      ...(r.failed === null ? [] : [`Stopped at the first failure: ${r.failed}.`]),
      "",
    ].join("\n");
  } finally {
    ledger.close();
  }
}

if (import.meta.main) await runCommand(() => priceBackfillCommand(process.argv.slice(2), process.env));

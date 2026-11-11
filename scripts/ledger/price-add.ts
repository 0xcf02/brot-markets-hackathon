/**
 * Purpose: a person's SOL/USD price for a gap of the price ledger (Sprint 31; services/ledger/src/prices/manual.ts): the
 *          chain cannot give back an account's past bytes, so when neither the recorder nor Hermes holds a price near a
 *          join with PRICE_MISSING or a statement's cut-off, a person adds one from a named source with a note, and every
 *          valuation that uses it says so (`rule: manual`). Since the fix round: the exponent is the feed's, −8; the
 *          value within 15% of the recorded prices nearby; `--by` an operator id (`role:<cto|ops|admin|team>` or
 *          `key:<short fingerprint>`), never a person's name. Refused over a recorded price at the same publish time,
 *          a price that is not positive, or a missing source or note. Writes the price ledger only.
 * Version: 0.1.0 (the fix round)
 * Sprint:  31 (the price ledger)
 *
 * Run (as the ledger's user): bun scripts/ledger/price-add.ts --ledger <prices.sqlite> --publish-time <unix seconds> \
 *   --price <integer, the mantissa at exponent -8> --source "<where it was read>" --note "<why>" --by <operator id>
 */
import { PRICES } from "../../services/ledger/src/domains";
import { addManualPrice, MANUAL_EXPONENT, OPERATOR_ID } from "../../services/ledger/src/prices/manual";
import { openDomain } from "../../services/ledger/src/store";
import { existing, need, parseFlags, runCommand, UsageError } from "../payouts/common";

export async function priceAddCommand(
  argv: readonly string[],
  now = () => Math.floor(Date.now() / 1_000),
): Promise<string> {
  const flags = parseFlags(argv, ["ledger", "publish-time", "price", "source", "note", "by"], []);
  const [time, price, by] = [need(flags, "publish-time"), need(flags, "price"), need(flags, "by")];
  if (!/^\d{1,12}$/.test(time)) throw new UsageError("--publish-time must be Unix seconds");
  if (!/^\d{1,20}$/.test(price)) throw new UsageError("--price must be a whole number (the price's mantissa)");
  if (!OPERATOR_ID.test(by)) throw new UsageError("--by must be role:<cto|ops|admin|team> or key:<short fingerprint>");
  const ledger = openDomain(existing(flags, "ledger"), PRICES);
  try {
    addManualPrice(ledger, {
      ...{ publishTime: Number(time), price: BigInt(price), exponent: MANUAL_EXPONENT },
      ...{ source: need(flags, "source"), note: need(flags, "note"), addedBy: by, addedAt: now() },
    });
    return `Added a manual price at ${time}: ${price} × 10^${MANUAL_EXPONENT} USD per SOL.\n`;
  } finally {
    ledger.close();
  }
}

if (import.meta.main) await runCommand(() => priceAddCommand(process.argv.slice(2)));

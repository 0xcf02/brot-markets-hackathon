/**
 * Purpose: what a run holds at its end that no payout rule shows (Sprint 56, lane qp, the fix round; red team F1 and F8, coordinator L-1):
 *          every program account is closed but the config, the fee vault and, after an R3 run, `LedgerRules`; every wallet the SDK's math
 *          owes something is one the run listed; and the fee vault's gain over the whole run is what Brot keeps by the run's own recomputed
 *          snapshot, plus a dust of at most one base unit for each join and two for the pot's own rounding, and never less.
 * Version: 0.1.0
 * Sprint:  56 (lane qp, fix round)
 */
import type { Address } from "@solana/kit";

import { programAccounts, walletsOf } from "../switches-ledger";
import type { Made } from "../switches-acts";
import type { Cx } from "./campaign-flow";
import type { Kept } from "./expect";
import { feeVaultPurse } from "./facts";
import { check, say, type QWorld } from "./world";

const ALLOWED = new Set(["globalConfig", "ledgerRules"]);

/** Nothing the program owns is left but the config, the fee vault (a data-less account) and R3's `LedgerRules`. */
export async function allClosed(w: QWorld) {
  const left = await programAccounts(w);
  const stray = left.filter((a) => !(ALLOWED.has(a.tag) || a.tag === "none"));
  check(stray.length === 0, `program accounts left open: ${stray.map((a) => `${a.tag} ${a.address}`).join(", ")}`);
  const vaults = left.filter((a) => a.tag === "none");
  check(vaults.length === 1, `${vaults.length} data-less program accounts left (only the fee vault may stay)`);
  say("closed", `only ${[...new Set(left.map((a) => a.tag))].join(", ")} left`);
  return left.length;
}

/** Every wallet the math owes is one the run counts. */
export function ownersChecked(w: QWorld, made: Made, owed: Map<string, unknown>) {
  const known = new Set<string>(walletsOf(w, made));
  for (const who of owed.keys()) check(known.has(who), `${who} is owed money and is not a wallet of the run`);
}

/** The fee vault's gain since the run began (its currency) against what Brot keeps, with the stated dust. */
export async function feeVaultHeld(cx: Cx, kept: Kept) {
  const now = await feeVaultPurse(cx);
  const was = cx.facts.feeBefore!;
  const gain = { sol: now.sol - was.sol, usdc: now.usdc - was.usdc };
  const mine = cx.usdc ? gain.usdc : gain.sol;
  const dust = BigInt(kept.entries) + 2n;
  check(
    mine >= kept.brot && mine - kept.brot <= dust,
    `the fee vault gained ${mine}, Brot keeps ${kept.brot} (dust at most ${dust})`,
  );
  if (cx.usdc) check(gain.sol === 0n, `the fee vault gained ${gain.sol} lamports in a USDC run`);
  return gain;
}
export type { Address };

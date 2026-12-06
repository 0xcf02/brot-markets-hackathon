/**
 * Purpose: golden payouts (Sprint 56, lane qp, the fix round, red team F2/F3): every run's per-wallet due, in base units, PINNED, so a
 *          change in what a run pays is a failed run and not a quiet one. The LiteSVM references assert almost no absolute amount (they
 *          assert relations), so the pins are the amounts this harness's independent oracle (./expect.ts: the SDK's pure functions over
 *          the run's own stakes and the config's rates) produced, each wallet in the run's own order (the creator, then the bakers); the
 *          one LiteSVM test that asserts absolute amounts, questions-ledger-money.test.ts, is run as `121m` and held to ITS numbers.
 *          `QP_GOLDEN=print` prints the table's lines instead of holding to them.
 * Version: 0.2.0 (Sprint 57, lane qw: `goldenReached`, the mechanical mark of a run that settled)
 * Sprint:  56 (lane qp, fix round)
 */
import type { Cx } from "./campaign-flow";
import { GOLDEN } from "./golden-table";
import { check, say } from "./world";

type Due = { sol: bigint; usdc: bigint };
let run = "";
/** Whether the run held its dues to the pinned ones: the mark of a run that settled and paid (the runner counts a run without it apart). */
let reached = false;
/** The runner names the run (the question's key: `79b`, `121v`) before each attempt; it also clears the mark. */
export const setRun = (name: string) => ((run = name), (reached = false));
export const goldenReached = () => reached;

/** Holds the run's dues, wallet by wallet in the run's order, to the pinned ones (or prints them). */
export function holdGolden(cx: Cx, owed: Map<string, Due>) {
  const label = `${process.env.QP_BINARY === "mainnet" ? "mainnet " : ""}${run}|${cx.usdc ? "usdc" : "sol"}`;
  const line = [...new Set(cx.made.parties)]
    .map((who) => owed.get(who) ?? { sol: 0n, usdc: 0n })
    .map((d) => `${d.sol}:${d.usdc}`)
    .join(",");
  if (process.env.QP_GOLDEN === "print") {
    reached = true;
    return console.log(`[golden] ${JSON.stringify(label)}: ${JSON.stringify(line)},`);
  }
  const pinned = GOLDEN[label];
  check(pinned !== undefined, `no golden payouts are pinned for ${label}`);
  check(pinned === line, `${label}: the dues ${line} are not the pinned ${pinned}`);
  say("golden", `${label}: ${line.split(",").length} wallets' dues equal the pinned amounts`);
  reached = true;
}

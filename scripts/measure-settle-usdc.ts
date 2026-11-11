/**
 * Purpose: the settle batch of a USDC campaign (Sprint 29, V5-PROGRAM-SPEC section 5.13): for each batch size, one
 *          transaction of that many `settle_entry` with their token tails (the token program, the mint, the token
 *          vault, each baker's ATA, the fee vault's token account), on a real USDC campaign in LiteSVM: its bytes
 *          against the 1,232-byte limit, its compute units, and whether it runs. Each transaction carries the
 *          keeper's two compute-budget instructions first (services/keeper/src/budget.ts), as the keeper lands it;
 *          `--budget=off` leaves them out. The SOL batch is scripts/measure-settle.ts's and the keeper's
 *          rehearsal's (`settle-batch:devnet`).
 * Usage:   bun scripts/measure-settle-usdc.ts [--batch=1,2,4,6,8,10,12] [--budget=on|off]
 * Version: 0.0.2
 * Sprint:  29 (USDC and co-creators)
 */
import {
  appendTransactionMessageInstructions,
  createTransactionMessage,
  getTransactionEncoder,
  pipe,
  setTransactionMessageFeePayerSigner,
  signTransactionMessageWithSigners,
  type Instruction,
} from "@solana/kit";
import { isFailedTransaction } from "@solana/kit-plugin-litesvm";

import { budgetInstructions } from "../services/keeper/src/budget";
import { resolveNo } from "../tests/brot/free-openings";
import * as P from "../tests/brot/program";
import * as U from "../tests/brot/usdc-support";
import { tallyAndFinalize } from "../tests/brot/vouchers";

const TX_LIMIT = 1232;
const arg = (name: string, fallback: string) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1] ?? fallback;
const batches = arg("batch", "1,2,4,6,8,10,12").split(",").map(Number);
/** The keeper's `SetComputeUnitLimit` and `SetComputeUnitPrice`; their bytes do not vary with the values. */
const budget = arg("budget", "on") === "on" ? budgetInstructions(1_400_000n, 1n) : [];

/** A finalized USDC campaign NO won, `k` bakers on NO with US$20 each, one on YES; their settlements. */
async function settling(k: number) {
  const w = await U.usdcWorld();
  const { campaign } = await U.openUsdc(w);
  const bakers = [];
  for (let n = 0; n < k; n++) {
    const baker = await U.usdcBaker(w);
    await U.joinUsdc(w, baker, campaign, P.Side.No, 20n * U.USD);
    bakers.push(baker.address);
  }
  await U.joinUsdc(w, w.baker, campaign, P.Side.Yes, 20n * U.USD);
  await resolveNo(w, campaign);
  await tallyAndFinalize(w, campaign, [...bakers, w.baker.address]);
  const ixs: Instruction[] = [];
  for (const baker of bakers) ixs.push(await U.settleEntryIx(w, campaign, baker));
  return { w, ixs };
}

const rows = [
  `| Entries per transaction (USDC, compute budget ${budget.length > 0 ? "on" : "off"}) | Transaction bytes | Compute units | CU per entry | Result |`,
  "|---|---|---|---|---|",
];
for (const k of batches) {
  const { w, ixs } = await settling(k);
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(w.client.payer, m),
    (m) => w.client.svm.setTransactionMessageLifetimeUsingLatestBlockhash(m),
    (m) => appendTransactionMessageInstructions([...budget, ...ixs], m),
  );
  const tx = await signTransactionMessageWithSigners(message);
  const size = getTransactionEncoder().encode(tx).length;
  if (size > TX_LIMIT) {
    rows.push(`| ${k} | ${size} | - | - | does not fit (${TX_LIMIT} bytes) |`);
    continue;
  }
  const result = w.client.svm.sendTransaction(tx);
  if (isFailedTransaction(result)) {
    rows.push(`| ${k} | ${size} | - | - | refused: ${String(result.err())} |`);
    continue;
  }
  const cu = result.computeUnitsConsumed();
  rows.push(`| ${k} | ${size} | ${cu.toLocaleString("en-US")} | ${(cu / BigInt(k)).toLocaleString("en-US")} | ok |`);
}
console.log(rows.join("\n"));

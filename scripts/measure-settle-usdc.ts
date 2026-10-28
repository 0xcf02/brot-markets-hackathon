/**
 * Purpose: the settle batch of a USDC campaign (Sprint 29, V5-PROGRAM-SPEC section 5.13): for each batch size, one
 *          transaction of that many `settle_entry` with their token tails (the token program, the mint, the token
 *          vault, each baker's ATA, the fee vault's token account), on a real USDC campaign in LiteSVM: its bytes
 *          against the 1,232-byte limit, its compute units, and whether it runs. The SOL batch is
 *          scripts/measure-settle.ts's and the keeper's rehearsal's (`settle-batch:devnet`).
 * Usage:   bun scripts/measure-settle-usdc.ts [--batch=1,2,4,6,8,10,12]
 * Version: 0.0.1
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

import { resolveNo } from "../tests/brot/free-openings";
import * as P from "../tests/brot/program";
import * as U from "../tests/brot/usdc-support";
import { tallyAndFinalize } from "../tests/brot/vouchers";

const TX_LIMIT = 1232;
const arg = (name: string, fallback: string) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1] ?? fallback;
const batches = arg("batch", "1,2,4,6,8,10,12").split(",").map(Number);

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
  "| Entries per transaction (USDC) | Transaction bytes | Compute units | CU per entry | Result |",
  "|---|---|---|---|---|",
];
for (const k of batches) {
  const { w, ixs } = await settling(k);
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(w.client.payer, m),
    (m) => w.client.svm.setTransactionMessageLifetimeUsingLatestBlockhash(m),
    (m) => appendTransactionMessageInstructions(ixs, m),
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

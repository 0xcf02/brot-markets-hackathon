/**
 * Purpose: the Zcash exit from a terminal (Privacy Week, 2026-10-20): a quote for turning SOL into shielded ZEC at a
 *          Zcash unified address through NEAR Intents 1Click (dry: no deposit address is made), and the status of a
 *          swap already paid. Read-only: this file sends nothing. The page's step 5 (/private) does the transfer;
 *          both share app/features/private-mode/one-click.ts. Mainnet only, like 1Click.
 * Version: 0.2.0
 * Sprint:  Privacy Week (Superteam Brasil), outside the roadmap
 *
 * Usage (Bun):
 *   bun scripts/privacy/zec-cashout.ts quote <lamports> <u1… unified address> <refund Solana address>
 *   bun scripts/privacy/zec-cashout.ts status <1Click deposit address>
 */
import { parseArgs } from "node:util";

import { oneClick, quoteSolToZec } from "../../app/features/private-mode/one-click";

async function main() {
  const { positionals } = parseArgs({ allowPositionals: true });
  const [command, ...args] = positionals;
  if (command === "quote") {
    const [lamports, recipient, refundTo] = args;
    if (!lamports || !/^\d+$/.test(lamports) || !recipient || !refundTo) {
      throw new Error("usage: quote <lamports> <u1 address> <refund Solana address>");
    }
    const quote = await quoteSolToZec(BigInt(lamports), recipient, refundTo, true);
    console.log(`in:  ${lamports} lamports (US$ ${quote.amountInUsd})`);
    console.log(`out: ${quote.amountOutFormatted} ZEC (US$ ${quote.amountOutUsd}), about ${quote.timeEstimate} s`);
  } else if (command === "status") {
    if (!args[0]) throw new Error("usage: status <deposit address>");
    console.log(JSON.stringify(await oneClick(`/status?depositAddress=${encodeURIComponent(args[0])}`), null, 2));
  } else throw new Error("commands: quote, status");
}

if (import.meta.main) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}

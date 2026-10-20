/**
 * Purpose: the Zcash leg of the private entry (Privacy Week, 2026-10-20): a quote for turning the campaign wallet's
 *          SOL into shielded ZEC at the baker's own Zcash unified address, through NEAR Intents 1Click, and the
 *          status of a swap already paid. Read-only: this file sends nothing. Mainnet only, like 1Click.
 * Version: 0.1.0
 * Sprint:  Privacy Week (Superteam Brasil), outside the roadmap
 *
 * Usage (Node 24 or Bun):
 *   node scripts/privacy/zec-cashout.ts quote <lamports> <u1… unified address> <refund Solana address>
 *   node scripts/privacy/zec-cashout.ts status <1Click deposit address>
 */
import { parseArgs } from "node:util";

const ONE_CLICK = "https://1click.chaindefuser.com/v0";
const SOL_ASSET = "nep141:sol.omft.near";
const ZEC_ASSET = "nep141:zec.omft.near";
const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const BECH32M_BODY = /^[02-9ac-hj-np-z]+$/;

/**
 * A mainnet unified address (ZIP-316): `u1`, then bech32m characters only. Only a unified address can carry an
 * Orchard receiver, which keeps the payment shielded; a transparent `t1…` address is refused, since it would show
 * the amount and the recipient on the Zcash chain. The receivers inside are not decoded here: use a wallet that
 * makes Orchard addresses (Zodl does by default).
 */
export function checkUnifiedAddress(value: string): string {
  const lower = value.trim().toLowerCase();
  if (lower.startsWith("t1") || lower.startsWith("t3"))
    throw new Error("a transparent t-address is public: use a u1… unified address");
  if (!lower.startsWith("u1") || lower.length < 100 || !BECH32M_BODY.test(lower.slice(2))) {
    throw new Error("not a mainnet unified address (u1…, from a shielded wallet such as Zodl)");
  }
  return lower;
}

/** The 1Click quote request for `lamports` of SOL into ZEC at `recipient`, refunded to `refundTo` on failure. */
export function quoteRequest(lamports: bigint, recipient: string, refundTo: string, dry: boolean) {
  if (!BASE58.test(refundTo)) throw new Error("the refund address is not a Solana address");
  return {
    dry,
    swapType: "EXACT_INPUT",
    slippageTolerance: 100,
    originAsset: SOL_ASSET,
    depositType: "ORIGIN_CHAIN",
    destinationAsset: ZEC_ASSET,
    amount: `${lamports}`,
    refundTo,
    refundType: "ORIGIN_CHAIN",
    recipient: checkUnifiedAddress(recipient),
    recipientType: "DESTINATION_CHAIN",
    deadline: new Date(Date.now() + 30 * 60_000).toISOString(),
  };
}

export async function oneClick(path: string, body?: unknown) {
  const response = await fetch(`${ONE_CLICK}${path}`, {
    method: body ? "POST" : "GET",
    headers: { "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = (await response.json()) as Record<string, unknown>;
  if (!response.ok) throw new Error(`1Click ${path}: ${String(json.message ?? response.status)}`);
  return json;
}

async function main() {
  const { positionals } = parseArgs({ allowPositionals: true });
  const [command, ...args] = positionals;
  if (command === "quote") {
    const [lamports, recipient, refundTo] = args;
    if (!lamports || !/^\d+$/.test(lamports) || !recipient || !refundTo) {
      throw new Error("usage: quote <lamports> <u1 address> <refund Solana address>");
    }
    const { quote } = (await oneClick("/quote", quoteRequest(BigInt(lamports), recipient, refundTo, true))) as {
      quote: Record<string, string | number>;
    };
    console.log(`in:  ${quote.amountInFormatted} SOL (US$ ${quote.amountInUsd})`);
    console.log(
      `out: ${quote.amountOutFormatted} ZEC (US$ ${quote.amountOutUsd}), at least ${quote.minAmountOut} zatoshis`,
    );
    console.log(`about ${quote.timeEstimate} s; Zcash withdrawal fee ${quote.withdrawFee} zatoshis`);
  } else if (command === "status") {
    if (!args[0]) throw new Error("usage: status <deposit address>");
    console.log(JSON.stringify(await oneClick(`/status?depositAddress=${encodeURIComponent(args[0])}`), null, 2));
  } else throw new Error("commands: quote, status");
}

if (import.meta.main ?? process.argv[1]?.endsWith("zec-cashout.ts")) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}

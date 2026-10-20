/**
 * Purpose: NEAR Intents' 1Click for the anonymous mode's Zcash exit (Privacy Week, 2026-10-20): the quote that turns
 *          the campaign wallet's SOL into ZEC at the baker's own shielded Zcash address, with the Solana address the
 *          SOL goes to, and the swap's status with its Zcash transaction. No React, no wallet: shared by
 *          zcash.ts and scripts/privacy/zec-cashout.ts. 1Click answers browsers (CORS *) and quotes with no key.
 * Version: 0.1.0
 * Sprint:  Privacy Week (Superteam Brasil), outside the roadmap
 */
export const ONE_CLICK = "https://1click.chaindefuser.com/v0";
const SOL_ASSET = "nep141:sol.omft.near";
const ZEC_ASSET = "nep141:zec.omft.near";
const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const BECH32M_BODY = /^[02-9ac-hj-np-z]+$/;

/**
 * A mainnet unified address (ZIP-316): `u1`, then bech32m characters only. Only a unified address can carry an
 * Orchard receiver, which keeps the payment shielded; a transparent `t1…` address is refused, since it would show
 * the amount and the recipient on the Zcash chain. The receivers inside are not decoded here: use a wallet that
 * makes Orchard addresses (Zashi does by default).
 */
export function checkUnifiedAddress(value: string): string {
  const lower = value.trim().toLowerCase();
  if (lower.startsWith("t1") || lower.startsWith("t3"))
    throw new Error("A transparent t-address is public: use a u1… unified address");
  if (!lower.startsWith("u1") || lower.length < 100 || !BECH32M_BODY.test(lower.slice(2))) {
    throw new Error("Not a mainnet unified address (u1…, from a shielded wallet such as Zashi)");
  }
  return lower;
}

/** The 1Click quote request for `lamports` of SOL into ZEC at `recipient`, refunded to `refundTo` on failure. */
export function quoteRequest(lamports: bigint, recipient: string, refundTo: string, dry: boolean) {
  if (!BASE58.test(refundTo)) throw new Error("The refund address is not a Solana address");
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

/** What the page shows of a quote, and the Solana address the SOL must go to (`dry` quotes have none). */
export type ZecQuote = {
  amountIn: bigint;
  amountInUsd: string;
  amountOutFormatted: string;
  amountOutUsd: string;
  timeEstimate: number;
  depositAddress?: string;
};

export async function quoteSolToZec(lamports: bigint, recipient: string, refundTo: string, dry = false) {
  const { quote } = (await oneClick("/quote", quoteRequest(lamports, recipient, refundTo, dry))) as {
    quote: Record<string, string | number>;
  };
  const depositAddress = typeof quote.depositAddress === "string" ? quote.depositAddress : undefined;
  if (!dry && !(depositAddress && BASE58.test(depositAddress)))
    throw new Error("1Click gave no Solana deposit address");
  if (BigInt(quote.amountIn) !== lamports) throw new Error("1Click quoted another amount than the one asked");
  return {
    amountIn: lamports,
    amountInUsd: String(quote.amountInUsd),
    amountOutFormatted: String(quote.amountOutFormatted),
    amountOutUsd: String(quote.amountOutUsd),
    timeEstimate: Number(quote.timeEstimate),
    depositAddress,
  } satisfies ZecQuote;
}

/** 1Click's swap states; the last three are final. */
export type SwapState =
  "PENDING_DEPOSIT" | "KNOWN_DEPOSIT_TX" | "INCOMPLETE_DEPOSIT" | "PROCESSING" | "SUCCESS" | "REFUNDED" | "FAILED";
export const FINAL_STATES: readonly SwapState[] = ["SUCCESS", "REFUNDED", "FAILED"];

type TxLink = { hash: string; explorerUrl: string };

export async function swapStatus(depositAddress: string) {
  const json = (await oneClick(`/status?depositAddress=${encodeURIComponent(depositAddress)}`)) as {
    status: SwapState;
    swapDetails?: { destinationChainTxHashes?: TxLink[] };
  };
  return { state: json.status, zcash: json.swapDetails?.destinationChainTxHashes ?? [] };
}

/** Tells 1Click the deposit landed, which speeds the swap up; a failure here changes nothing else. */
export const submitDeposit = (txHash: string, depositAddress: string) =>
  oneClick("/deposit/submit", { txHash, depositAddress }).then(
    () => true,
    () => false,
  );

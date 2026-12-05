/**
 * Purpose: A-3 for the site's acts that have no preparation of their own in the SDK (Sprint 34): a creator's cancel,
 *          an opening with a Levain credit, a join paid with a voucher. Without React and without any key: the program
 *          deploy this bundle was built for is checked first (A-8; a build that knows none never signs), the inputs
 *          are checked by the caller in the program's words, the instruction comes from the SDK's own builder with
 *          the connected wallet as a signer that cannot sign, the summary is read from the very bytes the wallet will
 *          sign (`summarizeMessage`, trusted only for this program's instructions), and the message is simulated on
 *          the cluster now. `ok` only when the summary is trusted and the simulation passes; the wallet then signs
 *          exactly those bytes (`walletTransactionOf`). The site never holds a key and never sends but through it.
 *          The most it can take counts the rents of the accounts the act creates for the wallet (the review round),
 *          and the act keeps its deploy and its blockhash's last height, which the sheet checks again at sign.
 * Version: 0.2.1 (the train fix round: the summary told the cluster and the Cake of a join; 0.2.0, the review round: the rents in the most, the deploy and the last valid height kept; 0.1.0, built)
 * Sprint:  34 (the site for v5)
 */
import { address, compileTransaction, createNoopSigner, type Instruction, type TransactionSigner } from "@solana/kit";
import { VersionedMessage, VersionedTransaction } from "@solana/web3.js";
import {
  assertDeploy,
  BROT_ERROR_CODES,
  errorMessage,
  rentExemptMinimum,
  type BrotErrorName,
  type Campaign,
  type SolanaRpc,
} from "@brot/sdk/read";
import {
  messageFor,
  simulate,
  summarizeMessage,
  type MessageSummary,
  type Allow,
  type PreparedSponsorPrize,
  type SummaryContext,
  type Simulation,
} from "@brot/sdk/tx";

export type PreparedAct = {
  ok: boolean;
  /** The summary's lines, read from the bytes the wallet signs. */
  lines: readonly string[];
  trusted: boolean;
  /** What the act can take from the wallet at most: the network fee and the rents of what it creates included. */
  lamportsAtMost: bigint;
  /** The rents in `lamportsAtMost`, said apart (an account's rent comes back when it closes). */
  rents: bigint;
  /** A USDC act's units at most, from the signer's USDC account (a USDC prize, 2026-11-11); absent in SOL. */
  usdcAtMost?: bigint;
  networkFee: bigint;
  simulation: { ok: boolean; error: string | null; errorName: string | null };
  messageBytes: Uint8Array;
  /** `BUILT_FOR` as the act was prepared with it, checked again at sign (sign-check.ts). */
  deploySlot: bigint | null | undefined;
  /** The blockhash's last valid block height; `null`: not known, so the sheet prepares it again before signing. */
  lastValidBlockHeight: bigint | null;
};

/** A-8 never signs blind: the site's build names no deploy. */
export class NoDeployKnown extends Error {
  override name = "NoDeployKnown";
}

const errorOf = (s: Simulation): string | null =>
  s.ok
    ? null
    : (s.errorMessage ?? s.errorName ?? JSON.stringify(s.err, (_, v) => (typeof v === "bigint" ? v.toString() : v)));

/** The rents of accounts of these sizes, as the cluster charges them now. */
export const rentsOf = async (rpc: SolanaRpc, sizes: readonly number[]): Promise<bigint> =>
  (await Promise.all(sizes.map((size) => rentExemptMinimum(rpc, size)))).reduce((a, b) => a + b, 0n);

/**
 * `build` makes the instruction for `wallet` (a signer that cannot sign); `campaign`, when the act is on one, lets the
 * summary name it in words. `deploySlot` is the deploy this bundle was built for (`BUILT_FOR`); `rentSizes`, the sizes
 * of the accounts the act creates with the wallet paying their rent.
 */
export async function prepareSiteAct(a: {
  rpc: SolanaRpc;
  wallet: string;
  /** `BUILT_FOR`: `null` never signs; left out (`undefined`, the SDK's convention), nothing is checked (tests). */
  deploySlot: bigint | null | undefined;
  build: (signer: TransactionSigner) => Promise<Instruction>;
  campaign?: { address: string; account: Campaign };
  rentSizes?: readonly number[];
  /** 37b's fix round: another program's instruction this act asks the summary to trust (the SDK's `Allow`). */
  allow?: Allow;
  /** D-3 (the train fix round): what the summary needs of a join on an R3 campaign: the site's cluster and the campaign's Cake (`cakesFor`). */
  summary?: Pick<SummaryContext, "cluster" | "cakes">;
  /** Sprint 56's fix round: instructions to go ahead of the act's own (the credit opening's compute-unit limit, SDK opening-budget.ts). */
  before?: readonly Instruction[];
}): Promise<PreparedAct> {
  if (a.deploySlot === null) throw new NoDeployKnown("this build of the site names no program deploy: it never signs");
  if (a.deploySlot !== undefined) await assertDeploy(a.rpc, a.deploySlot);
  const signer = createNoopSigner(address(a.wallet));
  const ix = await a.build(signer);
  const message = await messageFor(a.rpc, signer, ix, a.before);
  const messageBytes = new Uint8Array(compileTransaction(message).messageBytes);
  const context = {
    ...(a.campaign ? { campaigns: new Map([[a.campaign.address, a.campaign.account]]) } : {}),
    ...a.summary,
  };
  const summary = summarizeMessage(messageBytes, { signer: signer.address, context, allow: a.allow });
  const simulation = await simulate(a.rpc, message);
  const rents = await rentsOf(a.rpc, a.rentSizes ?? []);
  const lifetime = message.lifetimeConstraint;
  return {
    ok: summary.trusted && simulation.ok,
    lines: summary.lines,
    trusted: summary.trusted,
    lamportsAtMost: summary.lamportsAtMost + summary.networkFeeAtMost + rents,
    rents,
    networkFee: summary.networkFeeAtMost,
    simulation: {
      ok: simulation.ok,
      error: errorOf(simulation),
      errorName: simulation.ok ? null : simulation.errorName,
    },
    messageBytes,
    deploySlot: a.deploySlot,
    lastValidBlockHeight: "lastValidBlockHeight" in lifetime ? lifetime.lastValidBlockHeight : null,
  };
}

/**
 * An SDK preparation of its own (an added prize's `prepareSponsorPrize`) in the sheet's shape: its summary, its
 * simulation and its bytes; `most` is its debit at most (the payment's bound, the rent and the network fee).
 */
export function actOf(p: {
  summary: MessageSummary;
  simulation: Simulation;
  messageBytes: Uint8Array;
  most: bigint;
  rents: bigint;
  deploySlot: bigint | null | undefined;
  lastValidBlockHeight: bigint | null;
  usdcAtMost?: bigint;
}): PreparedAct {
  return {
    ok: p.summary.trusted && p.simulation.ok,
    lines: p.summary.lines,
    trusted: p.summary.trusted,
    lamportsAtMost: p.most,
    rents: p.rents,
    ...(p.usdcAtMost === undefined ? {} : { usdcAtMost: p.usdcAtMost }),
    networkFee: p.summary.networkFeeAtMost,
    simulation: { ok: p.simulation.ok, error: errorOf(p.simulation), errorName: p.simulation.errorName },
    messageBytes: new Uint8Array(p.messageBytes),
    deploySlot: p.deploySlot,
    lastValidBlockHeight: p.lastValidBlockHeight,
  };
}

/** An added prize's `prepareSponsorPrize` past its check (and, in USDC, its funds), in the sheet's shape: its debit at
 * most in lamports (a USDC prize's units are in the summary's lines), its rent, its lifetime. */
export function sponsorAct(
  p: Exclude<PreparedSponsorPrize, { stage: "check" | "funds" }>,
  deploySlot: bigint | null | undefined,
): PreparedAct {
  const lifetime = p.ok ? p.message.lifetimeConstraint : null;
  return actOf({
    summary: p.summary,
    simulation: p.simulation,
    messageBytes: new Uint8Array(p.ok ? p.transaction.messageBytes : new Uint8Array()),
    most: p.ok ? p.debit.maxTotal : p.summary.lamportsAtMost + p.summary.networkFeeAtMost,
    rents: p.ok ? p.debit.rent : 0n,
    // A USDC prize's units, said in the sheet's headline beside the SOL (the reviews' M-2/L-2), never only in a line.
    usdcAtMost: p.ok ? p.debit.usdc?.maxUnits : p.summary.unitsAtMost > 0n ? p.summary.unitsAtMost : undefined,
    deploySlot,
    lastValidBlockHeight: lifetime && "lastValidBlockHeight" in lifetime ? lifetime.lastValidBlockHeight : null,
  });
}

/** A refusal named as the program names it, in the IDL's message (`BrotErrorName` → its words). */
export const refusalWords = (name: BrotErrorName): string => errorMessage(BROT_ERROR_CODES[name]) ?? name;

/** The transaction the wallet receives: exactly the bytes the summary read, still unsigned. */
export const walletTransactionOf = (ready: Pick<PreparedAct, "messageBytes">): VersionedTransaction =>
  new VersionedTransaction(VersionedMessage.deserialize(ready.messageBytes));

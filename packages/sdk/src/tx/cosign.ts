/**
 * Purpose: the hand-off of a co-created opening between its two signers with no server between them (V5-PROGRAM-SPEC
 *          section 5.14, path B; Sprint 37b): the creator's half-signed transaction as a text payload (a link's
 *          fragment, which a browser never sends to a server, or a text to copy), and the co-creator's review of it
 *          before its own signature: the summary of the exact bytes read for the co-creator (read-only, not paying),
 *          the creator's signature checked, the creator's nonce still at the value the bytes carry (else it was used or
 *          a newer proposal replaced it), and the simulation of those bytes. `ok` only when all of it passed.
 *          The fix round: the bytes must be path B's one shape for this co-signer (./summary-cosign.ts), the tier's
 *          terms are named from the config, and an opening that would land too close to its deadline or entry close is
 *          refused, since a signed proposal lives until the creator renews its nonce (red team 3).
 * Version: 0.2.0 (Sprint 45's fix round: P-1c's window in `fitsSchedule`, on the named build; the chain's clock kept
 *          for the site's calendar; 0.1.0, Sprint 37b's fix round)
 * Sprint:  37b (the co-creator opening, switched off); 45
 */
import {
  getBase64Decoder,
  getBase64Encoder,
  decompileTransactionMessage,
  getCompiledTransactionMessageDecoder,
  getPublicKeyFromAddress,
  getTransactionDecoder,
  getTransactionEncoder,
  verifySignature,
  type Address,
  type Transaction,
} from "@solana/kit";

import { decodeGlobalConfig, signedTerms, type GlobalConfig } from "../read/accounts";
import { clusterFromName, type Cluster } from "../read/clusters";
import { Tier } from "../read/constants";
import { isRefusal } from "../read/errors";
import { requireFeedWindow } from "../read/feed-hours";
import { checkDuration, entriesCloseAt } from "../read/math/schedule";
import { configAddress } from "../read/pdas";
import { fetchRaw, readChainTime, type SolanaRpc } from "../read/rpc";
import { decodeNonce } from "./nonce";
import { simulateCompiled, type Simulation } from "./simulate";
import { summarizeMessage, type MessageSummary } from "./summary";
import { cosignShape, type CoOpening } from "./summary-cosign";

/** The payload's version prefix: a later format gets another, and this reader refuses it. */
export const COSIGN_PREFIX = "b1.";

/** A transaction as payload text: the prefix and its wire bytes in URL-safe base64, unpadded. */
export function encodeCoSign(transaction: Transaction): string {
  const b64 = getBase64Decoder().decode(getTransactionEncoder().encode(transaction));
  return COSIGN_PREFIX + b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** The transaction a payload carries, or `null` for text that is not one (another version, bad characters, bytes). */
export function decodeCoSign(text: string): Transaction | null {
  const body = text.trim();
  if (!body.startsWith(COSIGN_PREFIX)) return null;
  const b64 = body.slice(COSIGN_PREFIX.length).replace(/-/g, "+").replace(/_/g, "/");
  if (!/^[A-Za-z0-9+/]+$/.test(b64) || b64.length > 2_000) return null;
  try {
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    return getTransactionDecoder().decode(getBase64Encoder().encode(padded) as Uint8Array) as Transaction;
  } catch {
    return null;
  }
}

export type CoSignReview = {
  ok: boolean;
  summary: MessageSummary;
  /** The opening the bytes hold for this co-signer (path B's one shape), or `null` when they hold anything else. */
  opening: CoOpening | null;
  /** The fee payer (the creator) signed these exact bytes. */
  creatorSigned: boolean;
  /** The creator's nonce still holds the value these bytes carry: they can still land. */
  nonceCurrent: boolean;
  /** The opening would still open inside the program's schedule, and its build's window, a minute from now. */
  timely: boolean;
  /** Sprint 45: the chain's clock the review read, for a site's own calendar (`null` when nothing was read). */
  chainNow: bigint | null;
  simulation: Simulation | null;
};

/** The minute a co-signed opening may take to land, as the creation box allows (`SIGN_MARGIN_SECONDS`). */
export const COSIGN_LAND_SECONDS = 60n;

/** The compiled message and its instructions, or `null` when the bytes are not one. */
function readMessage(bytes: Transaction["messageBytes"]) {
  try {
    const compiled = getCompiledTransactionMessageDecoder().decode(bytes);
    return { compiled, instructions: decompileTransactionMessage(compiled).instructions };
  } catch {
    return null;
  }
}

/** Whether the nonce the message's first instruction names still holds the message's lifetime, its authority `payer`. */
async function nonceHolds(
  rpc: SolanaRpc,
  read: ReturnType<typeof readMessage>,
  payer: Address | null,
): Promise<boolean> {
  if (!read) return false;
  const account = read.instructions[0]?.accounts?.[0]?.address;
  const nonce = account ? decodeNonce(await fetchRaw(rpc, account)) : null;
  return nonce !== null && nonce.authority === payer && nonce.value === read.compiled.lifetimeToken;
}

/**
 * The opening still fits the program's schedule (`checkDuration`, entries closing after it opens) and, where the build
 * has it, P-1c's weekday window (`requireFeedWindow`, Sprint 45's fix round, red team I-1) a minute from now.
 */
function fitsSchedule(opening: CoOpening, now: bigint, config: GlobalConfig, cluster: Cluster): boolean {
  const at = now + COSIGN_LAND_SECONDS;
  try {
    checkDuration(at, opening.deadlineAt, config.schedule);
    requireFeedWindow(cluster, opening.kind, opening.feedId, at, opening.deadlineAt);
    return entriesCloseAt(at, opening.deadlineAt, config.schedule) > at;
  } catch (error) {
    if (isRefusal(error)) return false;
    throw error;
  }
}

/** The co-creator's review of `transaction` before its wallet signs it (module documentation). */
export async function reviewCoSign(a: {
  rpc: SolanaRpc;
  transaction: Transaction;
  cosigner: Address;
  /** The build the bytes go to, devnet's when absent (`clusterFromName`): its window applies at the review. */
  cluster?: Cluster;
}): Promise<CoSignReview> {
  const bytes = a.transaction.messageBytes;
  const read = readMessage(bytes);
  const payer = read ? (read.compiled.staticAccounts[0] ?? null) : null;
  const shape = read && payer ? cosignShape(read.instructions, payer, a.cosigner) : null;
  const opening = shape && shape.problem === null ? shape.opening : null;
  const [configRaw, chain] = await Promise.all([fetchRaw(a.rpc, await configAddress()), readChainTime(a.rpc)]);
  const config = configRaw ? decodeGlobalConfig(configRaw) : null;
  // The tier's terms as the config holds them, named when their version is the one the bytes bind (red team 9).
  const context = config && opening ? { terms: signedTerms(config, opening.tier as Tier) } : undefined;
  const summary = summarizeMessage(bytes, { cosigner: a.cosigner, context });
  const signature = payer ? a.transaction.signatures[payer] : null;
  let creatorSigned = false;
  if (payer && signature) {
    creatorSigned = await verifySignature(await getPublicKeyFromAddress(payer), signature, bytes).catch(() => false);
  }
  const nonceCurrent = opening !== null && (await nonceHolds(a.rpc, read, payer));
  const cluster = a.cluster ?? clusterFromName(undefined);
  const timely = opening !== null && config !== null && fitsSchedule(opening, chain.unixTimestamp, config, cluster);
  const passed = summary.trusted && opening !== null && creatorSigned && nonceCurrent && timely;
  const simulation = passed ? await simulateCompiled(a.rpc, a.transaction) : null;
  const ok = passed && simulation?.ok === true;
  return { ok, summary, opening, creatorSigned, nonceCurrent, timely, chainNow: chain.unixTimestamp, simulation };
}

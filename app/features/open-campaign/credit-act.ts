/**
 * Purpose: an opening with a Levain credit without React (Sprint 34, the review round): the A-3 preparation of
 *          `user_open_with_credit` through site-act.ts from the very arguments the box checked (the SDK's
 *          `buildOpenWithCredit`, the curve's config for a graduation campaign, the config's question grid), with the
 *          three rents the opening's accounts take (campaign, vault, question marker) in the most it takes; and the
 *          paid opening's retry guard (retry-guard.ts, T17, A-9) for it: the record saved at the hand-off with the
 *          box's id and the blockhash's last height, deleted at once when the wallet refused, and otherwise watched by
 *          the paid flow's own rule (a campaign at the id with this wallet as creator: it landed). After a reload the
 *          box reuses the saved id, so a second try is refused by the program (the campaign exists) and a credit is
 *          never spent twice; the paid flow resumes the watch of a handed record when the box loads.
 *          Since 2026-11-11 a credit opens in USDC too, with the config's mint and its token vault's rent.
 * Version: 0.2.1 (Sprint 45's fix round: Brot's hours and the site's calendar again at the preparation; 0.2.0, USDC
 *          credit openings; 0.1.0, Sprint 34's review)
 * Sprint:  34 (the review's fix round); USDC on devnet; 45
 */
import type { Address } from "@solana/kit";
import {
  ACCOUNT_LEN,
  bytesToHex,
  configAddress,
  Currency,
  decodeGlobalConfig,
  fetchRaw,
  readChainTime,
  SYSTEM_PROGRAM_ID,
  TOKEN_ACCOUNT_LEN,
  type SolanaRpc,
} from "@brot/sdk/read";
import { buildOpenWithCredit, openingComputeLimit } from "@brot/sdk/tx";

import { prepareSiteAct, type PreparedAct } from "../act/site-act";
import type { KeyValueStore } from "../entry/retry-guard";
import type { BoxCheck } from "./check";
import { windowedHours } from "../feed-hours/closed-days";
import { hoursAt } from "./hours-check";
import { FEED_CLUSTER } from "./reads";
import {
  clearAttemptOpening,
  handedRecord,
  idFor,
  saveOpening,
  updateOpening,
  type PendingOpening,
} from "./retry-guard";

export type CreditArgs = NonNullable<BoxCheck["args"]>;

/** The rents an opening's accounts take from the creator: the campaign, its vault and its question marker. */
export const OPENING_RENT_SIZES = [ACCOUNT_LEN.campaign, ACCOUNT_LEN.vault, ACCOUNT_LEN.questionMarker] as const;

/** A USDC credit opening's token tail: the config's mint, read now; refused while the config names none. */
async function usdcOf(rpc: SolanaRpc, currency: Currency | undefined): Promise<{ mint: Address } | undefined> {
  if (currency !== Currency.Usdc) return undefined;
  const raw = await fetchRaw(rpc, await configAddress());
  const mint = raw ? decodeGlobalConfig(raw).usdcMint : null;
  if (!mint || mint === SYSTEM_PROGRAM_ID) throw new Error("USDC openings are not available right now. Open in SOL.");
  return { mint };
}

export async function prepareCreditOpening(a: {
  rpc: SolanaRpc;
  wallet: string;
  args: CreditArgs;
  metricAccount?: Parameters<typeof buildOpenWithCredit>[0]["metricAccount"];
  curveConfig?: Parameters<typeof buildOpenWithCredit>[0]["curveConfig"];
  poolAccounts?: Parameters<typeof buildOpenWithCredit>[0]["poolAccounts"];
  gridSecs: number | null;
  deploySlot: bigint | null | undefined;
}): Promise<PreparedAct> {
  const tier = a.args.tier as Parameters<typeof buildOpenWithCredit>[0]["args"]["tier"];
  // 2026-11-11: a credit opens in USDC too (the program takes either); its token vault is one more rent.
  const usdc = await usdcOf(a.rpc, a.args.currency);
  return prepareSiteAct({
    rpc: a.rpc,
    wallet: a.wallet,
    deploySlot: a.deploySlot,
    rentSizes: usdc ? [...OPENING_RENT_SIZES, TOKEN_ACCOUNT_LEN] : OPENING_RENT_SIZES,
    // Sprint 56's fix round: a credit opening reads the feed list as a paid one does, so it goes with the opening's own limit (SDK opening-budget.ts).
    before: [openingComputeLimit()],
    build: (creator) =>
      buildOpenWithCredit({
        creator,
        args: { ...a.args, tier, expectedParamsVersion: a.args.expectedParamsVersion },
        metricAccount: a.metricAccount,
        curveConfig: a.curveConfig,
        poolAccounts: a.poolAccounts,
        questionGridSecs: a.gridSecs ?? undefined,
        usdc,
      }),
  });
}

/**
 * Sprint 45's fix round: a gold or stock credit opening held again to Brot's hours and the site's calendar, at the
 * chain's clock read when the wallet is about to be asked; the refusal's words, or `null` when nothing stops it.
 */
export async function creditHoursRefusal(rpc: SolanaRpc, args: CreditArgs): Promise<string | null> {
  const feedHex = bytesToHex(args.feedId);
  if (windowedHours(FEED_CLUSTER, args.kind, feedHex) === null) return null;
  const now = (await readChainTime(rpc)).unixTimestamp;
  return (
    hoursAt({ cluster: FEED_CLUSTER, kind: args.kind, feedHex, now, deadlineAt: args.deadlineAt })[0]?.text ?? null
  );
}

/**
 * The record of a credit opening's hand-off, saved before the wallet gets the bytes: the box's id (its saved record's
 * when one is kept, so a retry reuses it), the blockhash's last valid height. `null` when the act has no known height
 * or a saved record holds another id (the box read before it was saved: prepare again).
 */
export function creditHandOff(
  store: KeyValueStore | null,
  creator: string,
  id: bigint,
  ready: Pick<PreparedAct, "lastValidBlockHeight">,
): PendingOpening | null {
  const record = idFor(store, creator, () => id);
  if (record.id !== id.toString() || ready.lastValidBlockHeight === null) return null;
  const handed = handedRecord(record, ready.lastValidBlockHeight);
  saveOpening(store, handed);
  return handed;
}

/** What the wallet answered: a signature (kept on the record for the watch), or a proven refusal (record deleted). */
export function creditAnswered(
  store: KeyValueStore | null,
  record: PendingOpening,
  answer: { signature: string } | { notSent: true } | { maybe: true },
): PendingOpening | null {
  if ("notSent" in answer) {
    clearAttemptOpening(store, record);
    return null;
  }
  const next = "signature" in answer ? { ...record, signature: answer.signature } : record;
  updateOpening(store, next);
  return next;
}

/**
 * Purpose: what a wallet received, summed from the program's settlement events and nothing else (Sprint 12 DoD: the
 *          sum on screen equals the wallet's `EntrySettled` and `CreatorShareSettled` events): as a baker (each entry's
 *          payout, refund or zero), as a creator (the 1%, paid or claimed from a reserve), and as whoever opened (the
 *          prize, and the opening fee refunded on a house-failure void, from `PrizeSettled`). Each event counts once.
 *          Also what the wallet put in, by side, from its `EntryAdded` events, for an entry the program has closed.
 *          Since Sprint 34 an entry's Turbo counts in what reached the baker (`EntrySettled.amount + turbo_amount`),
 *          kept apart as `turbo` for the Turbo rows, and an entry paid with a voucher counts in what went in with the
 *          voucher's part kept apart (`voucher`): it was never the baker's, so no screen counts it as a loss.
 * Version: 0.3.1 (Sprint 34's review: the voucher's part apart; 0.3.0, the Turbo, the voucher entries; 0.2.0, the
 *          security review: a share paid by the close)
 * Sprint:  12 (site: my entries and campaign states); 34
 *
 * An entry's rent comes back with its payout but is not in `EntrySettled.amount`: it was the wallet's own deposit,
 * not a payout, so it is not counted as received.
 */
import { Side, uniqueEvents, type DecodedEvent } from "@brot/sdk/read";

import { namesWallet } from "./history";

export type Received = {
  /** `EntrySettled.amount + turbo_amount`: what reached the baker, the pot's payout and the Turbo's (Sprint 34). */
  asBaker: bigint;
  /** `EntrySettled.turbo_amount`: the Turbo part of `asBaker` (Sprint 34). */
  turbo: bigint;
  /** `CreatorShareSettled.amount`: the creator's 1%. */
  asCreator: bigint;
  /** `PrizeSettled`: the prize back to whoever opened, and the opening fee on a house-failure void. */
  prize: bigint;
  openingFee: bigint;
  /** Whether a settlement of this wallet's entry was seen (a zero payout included). */
  entrySettled: boolean;
  /** The creator share was paid by the campaign's close (close-share.ts), not by `settle_creator_share`. */
  shareAtClose: boolean;
};

export const NOTHING: Received = {
  asBaker: 0n,
  turbo: 0n,
  asCreator: 0n,
  prize: 0n,
  openingFee: 0n,
  entrySettled: false,
  shareAtClose: false,
};

export const totalOf = (r: Received): bigint => r.asBaker + r.asCreator + r.prize + r.openingFee;

export type ReceivedSummary = { byCampaign: Map<string, Received>; total: bigint };

/**
 * What `wallet` received, by campaign and in all, from `events` (any order; duplicates dropped), and the creator
 * shares its campaigns' closes paid it (`sharesPaidAtClose`, read from those campaigns' own events).
 */
export function receivedBy(
  wallet: string,
  events: readonly DecodedEvent[],
  paidAtClose: ReadonlyMap<string, bigint> = new Map(),
): ReceivedSummary {
  const byCampaign = new Map<string, Received>();
  const add = (campaign: string, change: Partial<Received>) => {
    const was = byCampaign.get(campaign) ?? NOTHING;
    byCampaign.set(campaign, {
      asBaker: was.asBaker + (change.asBaker ?? 0n),
      turbo: was.turbo + (change.turbo ?? 0n),
      asCreator: was.asCreator + (change.asCreator ?? 0n),
      prize: was.prize + (change.prize ?? 0n),
      openingFee: was.openingFee + (change.openingFee ?? 0n),
      entrySettled: was.entrySettled || (change.entrySettled ?? false),
      shareAtClose: was.shareAtClose || (change.shareAtClose ?? false),
    });
  };
  for (const [campaign, share] of paidAtClose) add(campaign, { asCreator: share, shareAtClose: true });
  for (const event of uniqueEvents(events)) {
    if (!namesWallet(event, wallet)) continue;
    if (event.name === "EntrySettled") {
      const turbo = event.data.turboAmount;
      add(event.data.campaign, { asBaker: event.data.amount + turbo, turbo, entrySettled: true });
    }
    if (event.name === "CreatorShareSettled") add(event.data.campaign, { asCreator: event.data.amount });
    if (event.name === "PrizeSettled") {
      add(event.data.campaign, { prize: event.data.prizeReturned, openingFee: event.data.openingFeeReturned });
    }
  }
  let total = 0n;
  for (const received of byCampaign.values()) total += totalOf(received);
  return { byCampaign, total };
}

/**
 * What went in by side, the Turbo paid on top, and the part of the sides a voucher paid (Sprint 34): a voucher's
 * principal is its loader's, never the baker's, and a refund sends it to the fee vault (spec §5.8), so a screen
 * shows it apart and never counts it as the baker's money.
 */
export type Put = { yes: bigint; no: bigint; turbo?: bigint; voucher?: bigint };

/** What `wallet` put into each campaign, by side, from its `EntryAdded` and `VoucherUsed` events (each once). */
export function putBy(wallet: string, events: readonly DecodedEvent[]): Map<string, Put> {
  const put = new Map<string, Put>();
  for (const event of uniqueEvents(events)) {
    if ((event.name !== "EntryAdded" && event.name !== "VoucherUsed") || event.data.baker !== wallet) continue;
    const was = put.get(event.data.campaign) ?? { yes: 0n, no: 0n };
    // The Turbo and the voucher's part are kept only when there is one, so a plain entry reads as before. A voucher
    // join's Turbo is the baker's own SOL (Sprint 28); its amount is the voucher's.
    const turbo = (was.turbo ?? 0n) + event.data.turboAmount;
    const voucher = (was.voucher ?? 0n) + (event.name === "VoucherUsed" ? event.data.amount : 0n);
    const more = { ...(turbo > 0n ? { turbo } : {}), ...(voucher > 0n ? { voucher } : {}) };
    put.set(
      event.data.campaign,
      event.data.side === Side.Yes
        ? { ...was, yes: was.yes + event.data.amount, ...more }
        : { ...was, no: was.no + event.data.amount, ...more },
    );
  }
  return put;
}

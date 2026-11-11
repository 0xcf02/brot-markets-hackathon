/**
 * Purpose: the v5 facts of the team panel's pages (Sprint 33), from the indexer's books, all rebuildable from the chain:
 *          each KOL's Levain credits as the last `CreditsSet` or `CreditsClosed` left them (the KOLs page); each added
 *          prize with what its settlement returned (the sponsors page); the vouchers in totals by state, and the expired
 *          ones still loaded by address and loader only, for anyone to reclaim (a voucher's lamports are a Crumbs
 *          redemption, which only its owner sees, spec §9.3); the house campaigns not closed (the house page); Brot's
 *          money apart by source (the balances page): what `FeeCollected` moved to the fee vault with the house share
 *          inside it, Brot's part of the added prizes (`SponsorPrizeAdded`) held in campaigns not closed, kept by the
 *          closed ones and returned on a void or a house cancel (the `sponsor_brot_returned` split), and every
 *          `FeesSwept`; and the seeders' volume by week (each join the program flagged SEEDER). Judged at the server's
 *          clock. Reads only.
 *          Since the fix round the swept total counts every `FeesSwept`, not only the 50 listed. Since 2026-11-11 each
 *          prize carries its campaign's currency, so the sponsors page never reads a USDC prize's units as lamports.
 * Version: 0.1.2 (each prize's currency; 0.1.1, the fix round: the swept total)
 * Sprint:  33 (the team panel for v5); USDC on devnet
 */
import type { AdminPanel } from "@brot/sdk/schemas";

import type { Store } from "../db/store";
import { lamportSum, many, notUsdc, one } from "./sql";

const WEEK = 7 * 86_400;
/** 1970-01-05, a Monday: the weeks run Monday to Monday, UTC, as the ledger's (statements/time.ts) [PROP]. */
const MONDAY = 345_600;

export function computeAdminPanel(store: Store, now: number): AdminPanel {
  const credits = many<AdminPanel["credits"][number]>(
    store,
    `SELECT creator, loaf, batch, bakery, level, expires_at, revision, set_by, rent_payer, grants, closed
     FROM credits ORDER BY closed, creator`,
  );
  // Each prize with its campaign's currency (2026-11-11: a USDC campaign takes a prize, its amounts in units).
  const prizes = many<AdminPanel["sponsor_prizes"][number]>(
    store,
    `SELECT p.campaign, p.opening, p.sponsor, p.is_creator, p.usd, p.paid, p.prize_lamports, p.brot_lamports, p.settled,
       p.prize_returned, p.brot_returned, p.added_time, COALESCE(c.currency, 'unknown') AS currency
     FROM sponsor_prizes p LEFT JOIN campaigns c ON c.address = p.campaign AND c.opening = p.opening
     ORDER BY p.added_slot DESC LIMIT 200`,
  );
  const states = many<{ state: string; n: number; lamports: string }>(
    store,
    `SELECT state, COUNT(*) AS n, ${lamportSum("lamports")} AS lamports FROM vouchers WHERE currency != 'Usdc' GROUP BY state`,
  );
  const byState = (s: string) => {
    const r = states.find((x) => x.state === s);
    return { count: r?.n ?? 0, lamports: r?.lamports ?? "0" };
  };
  const expired = many<{ voucher: string; loaded_by: string; expires_at: number }>(
    store,
    `SELECT voucher, loaded_by, expires_at FROM vouchers WHERE state = 'loaded' AND expires_at < $now
     ORDER BY expires_at LIMIT 200`,
    { now },
  );
  const house = many<AdminPanel["house"][number]>(
    store,
    `SELECT address, opening, id, kind, status, creator, deadline_at, entries_open, question FROM campaigns
     WHERE origin = 'House' AND closed = 0 ORDER BY deadline_at`,
  );
  const fees = one<{ collected: string; house: string; added: string; returned: string; held: string }>(
    store,
    `SELECT ${lamportSum("fee_collected")} AS collected, ${lamportSum("house_share")} AS house,
       ${lamportSum("sponsor_brot_lamports")} AS added, ${lamportSum("sponsor_brot_returned")} AS returned,
       ${lamportSum("CASE WHEN closed = 0 THEN CAST(sponsor_brot_lamports AS INTEGER) - CAST(sponsor_brot_returned AS INTEGER) ELSE 0 END")} AS held
     FROM campaigns WHERE currency != 'Usdc'`,
  );
  const sweeps = many<{ signature: string; block_time: number | null; amount: string; fee_recipient: string }>(
    store,
    `SELECT signature, block_time, json_extract(data, '$.amount') AS amount,
       json_extract(data, '$.feeRecipient') AS fee_recipient
     FROM events WHERE name = 'FeesSwept' ORDER BY slot DESC LIMIT 50`,
  ).map((s) => ({ ...s, amount: String(s.amount) }));
  // Every sweep, not only the 50 listed (Sprint 33's fix round).
  const swept = one<{ total: string }>(
    store,
    `SELECT ${lamportSum("json_extract(data, '$.amount')")} AS total FROM events WHERE name = 'FeesSwept'`,
  ).total;
  const seeders = many<{ week: number; seeded: string; joins: number; wallets: number }>(
    store,
    `SELECT ((block_time - ${MONDAY}) / ${WEEK}) AS week, ${lamportSum("amount")} AS seeded, COUNT(*) AS joins,
       COUNT(DISTINCT baker) AS wallets
     FROM entries x WHERE is_seeder = 1 AND block_time IS NOT NULL AND ${notUsdc("x")} GROUP BY week ORDER BY week DESC LIMIT 12`,
  );
  const slot = one<{ slot: number | null }>(store, "SELECT MAX(slot) AS slot FROM events").slot;
  const kept = BigInt(fees.added) - BigInt(fees.returned) - BigInt(fees.held);
  return {
    ...{ judged_at: String(now), as_of_slot: String(slot ?? 0), credits, sponsor_prizes: prizes },
    vouchers: {
      ...{ loaded: byState("loaded"), spent: byState("spent"), reclaimed: byState("reclaimed") },
      expired: expired.map((v) => ({ voucher: v.voucher, loaded_by: v.loaded_by, expires_at: v.expires_at })),
    },
    house,
    fees: {
      ...{ fee_collected: fees.collected, house_share: fees.house, sponsor_brot_added: fees.added },
      ...{ sponsor_brot_returned: fees.returned, sponsor_brot_held: fees.held },
      sponsor_brot_kept: (kept > 0n ? kept : 0n).toString(),
      swept,
      sweeps,
    },
    seeders: seeders.map((s) => ({ ...s, week_start: s.week * WEEK + MONDAY })),
  };
}

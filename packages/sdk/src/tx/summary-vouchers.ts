/**
 * Purpose: what the summary says for Sprint 27's instructions, from their own bytes (V5-PROGRAM-SPEC sections 5.6 and
 *          5.8): a seeder's entry (its US$, the most it can cost, the SOL price below which that bound refuses it, the
 *          range and window the program checks, the guards), a voucher's load (who funds it, for whom, what it holds
 *          and pays in rent), its spend as an entry (from the voucher, not the baker's wallet, its rent back to its
 *          loader, a refund of it to Brot's fee vault), and its reclaim. Kept apart from ./summary-brot.ts, which it
 *          would push past 200 lines; read against the program's handlers (`seeder_join_campaign.rs`,
 *          `voucher_load.rs`, `join_with_voucher.rs`, `voucher_reclaim.rs`).
 * Version: 0.1.2 (Sprint 28: a voucher join's Turbo, from the baker's wallet, ./summary-turbo.ts; 0.1.1, Sprint 26: a
 *          reclaim names the fee vault, where it goes once the loader no longer holds the role)
 * Sprint:  27 (seeders, USD at entry and vouchers); 26; 28
 */
import type { Campaign } from "../read/accounts";
import { ACCOUNT_LEN } from "../read/constants";
import { formatBps, formatSol, formatUsdCents } from "../read/format";
import { turboPhrase } from "./summary-turbo";
import { sideWord } from "./summary-sides";

/** The runtime's default rent of a 96-byte `Voucher`, 6,960 lamports a byte with the 128-byte header (1,559,040). */
export const DEFAULT_VOUCHER_RENT = (BigInt(ACCOUNT_LEN.voucher) + 128n) * 6_960n;

type Said = { text: string; lamports: bigint };
type Slots = Record<string, { address: string }>;

const guards = (d: Record<string, any>) =>
  `refused if the return estimate is below ${formatBps(d.minReturnBps)} or the entry total is not ${formatSol(d.expectedEntryTotal)} SOL`;

const rents = (d: Record<string, any>) =>
  d.expectedEntryTotal === 0n ? "the rents of the entry and of the join's record" : "the rent of the join's record";

/** `seeder_join_campaign`: the most it takes from the seeder is `max_lamports`; the rents are apart and come back. */
export function describeSeederJoin(d: Record<string, any>, a: Slots, about: string): Said {
  const usd: bigint = d.usd;
  const most: bigint = d.maxLamports;
  const price =
    most === 0n
      ? ""
      : ` (refused if Pyth's SOL/USD price less its confidence is below ${formatUsdCents((usd * 100_000_000_000n) / most)} when it lands)`;
  return {
    text: `Seeder entry in campaign ${a.campaign.address}${about} on ${sideWord(d)} from ${a.seeder.address} under creation rules version ${d.expectedParamsVersion}: US$${usd}, at most ${formatSol(most)} SOL${price}, all of it the entry, flagged SEEDER, with no Turbo; refused outside the config's seeder range, after the campaign's seeder window or with a stale price; ${guards(d)}; plus ${rents(d)} (returned to the seeder when the campaign settles)`,
    lamports: most,
  };
}

/** `voucher_load`: the loader funds the voucher and pays its rent, both its own SOL. */
export function describeVoucherLoad(d: Record<string, any>, a: Slots): Said {
  return {
    text: `Load a voucher of ${formatSol(d.lamports)} SOL for ${d.baker} (nonce ${d.nonce}) at ${a.voucher.address}, signed by ${a.loader.address} as the voucher authority or the admin (any other key is refused, and so is a voucher for the loader itself); ${a.loader.address} pays the voucher and its rent, at most ${formatSol(DEFAULT_VOUCHER_RENT)} SOL: the rent comes back to it when the voucher is spent, the voucher too when it is reclaimed after it expires (the config's voucher validity from when it lands)`,
    lamports: d.lamports + DEFAULT_VOUCHER_RENT,
  };
}

/** `user_join_with_voucher`: the entry comes from the voucher; the baker pays only the rents and any Turbo (Sprint 28),
 * whose surcharge on the voucher's amount the screen cannot know from the bytes: the bound is what the baker risks. */
export function describeVoucherJoin(d: Record<string, any>, a: Slots, about: string, campaign?: Campaign): Said {
  const turbo = turboPhrase(null, d.maxTurboLamports, campaign);
  return {
    text: `Spend voucher ${a.voucher.address} as ${a.baker.address}'s entry in campaign ${a.campaign.address}${about} on ${sideWord(d)}: the whole voucher joins the pot from the voucher, not from the baker's wallet, flagged VOUCHER, with ${turbo}; refused unless the voucher is the baker's, unexpired and at least the campaign's minimum entry; its rent goes back to its loader ${a.loader.address}; if the entry is refunded, its voucher principal goes to Brot's fee vault, never to the baker; ${guards(d)}; plus ${rents(d)} (returned to the baker when the campaign settles)`,
    lamports: d.maxTurboLamports,
  };
}

/** `voucher_reclaim`: any wallet; the voucher's every lamport goes to its stored loader, or to the fee vault once that
 * loader no longer holds the role (spec 1.0.5, Sprint 26). */
export function describeVoucherReclaim(a: Slots): Said {
  return {
    text: `Reclaim expired voucher ${a.voucher.address}: its lamports and its rent go back to its loader ${a.loader.address} while that loader is still the voucher authority or the admin, else to Brot's fee vault ${a.feeVault.address}, and it closes (refused before it expires, or with another loader)`,
    lamports: 0n,
  };
}

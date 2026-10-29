/**
 * Purpose: the words of the Crumbs page (V5-PROGRAM-SPEC 1.0.5 §5.8, §9.3; Sprint 34; D-m vocabulary; English per
 *          L-01): what Crumbs are, how the balance is shown (only to the wallet's owner, after it signs a message; the
 *          wording Ronaldo approved on 2026-10-26 for Sprint 32's question 9: "shown only to the wallet's owner;
 *          computed from public entries; a voucher is loaded on-chain to the wallet", never a secret balance), and the
 *          wallet's vouchers. The exchange rate and the fund come from the ledger's rules; the announcement text is the
 *          partners' open item. Nothing here promises a value.
 * Version: 0.1.0
 * Sprint:  34 (the site for v5)
 */
import { formatSol } from "@brot/sdk/read";

const sol = (lamports: bigint) => formatSol(lamports).replace(/\.?0+$/, "");

export const CRUMBS = {
  kicker: "Crumbs",
  title: "Your Crumbs",
  lead: "A baker earns Crumbs on an entry that was on time and on the side that lost: 1 Crumb per US$1, valued when the entry was made. Refunds, seeder entries and entries paid with a voucher earn none. Every 1,000 Crumbs can be exchanged for a US$2 entry voucher, in weekly batches.",
  privacy:
    "Your balance is shown only to you, after your wallet signs a short message. Brot stores no balance and no record of this read; to limit requests it remembers your wallet for up to an hour, in memory only. Your balance is computed from your wallet's public entries, so anyone could work it out from the chain, and a voucher you get for Crumbs is loaded on-chain to your wallet.",
  connect: "Connect the wallet whose Crumbs you want to see.",
  noSign: "This wallet cannot sign messages, so its Crumbs cannot be shown here.",
  show: "Show my Crumbs",
  signing: "Waiting for your wallet to sign…",
  balance: (n: string) => `${Number(n).toLocaleString("en-US")} Crumbs`,
  detail: (earned: string, used: string) =>
    `${Number(earned).toLocaleString("en-US")} earned, ${Number(used).toLocaleString("en-US")} exchanged for vouchers.`,
  pending: (n: number) =>
    n === 0 ? null : `${n} ${n === 1 ? "campaign is" : "campaigns are"} still being counted: their Crumbs appear once the entry's US$ value is known.`,
  asOf: (slot: string) => `Counted up to slot ${slot}.`,
  failed: (why: string) => `Your Crumbs could not be shown: ${why}`,
  notVerified: "the signed message did not verify. Ask again.",
  busy: "too many requests right now. Try again in a minute.",
  unavailable: "the Crumbs service is not reachable from this site yet.",
  vouchersTitle: "Your entry vouchers",
  vouchersLead:
    "A voucher becomes a whole entry in a campaign whose minimum it reaches: on the campaign page, pay your entry with it on YES or NO. Its amount never comes back as SOL: if the campaign is refunded, the voucher's part goes to Brot.",
  noVouchers: "This wallet holds no voucher.",
  voucher: (lamports: bigint, until: string) => `${sol(lamports)} SOL, until ${until}`,
  expired: "expired",
} as const;

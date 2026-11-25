/**
 * Purpose: the words of "My entries" (Sprint 12; D-m vocabulary; English per L-01, route `/my-entries` confirmed by
 *          the founder): the wallet prompt, the totals received and waiting, each row's state, sides and payout, how
 *          far back the history was read, and what to do when a read fails. Brot's service pays by itself, at no set time,
 *          so a final amount not yet sent says "Waiting for payout" and promises no time (founder, 2026-10-10). Under the
 *          intro, the way to "My campaigns". Since 2026-11-14 the dashboard's filters, orders and biggest win, and a
 *          finished row's answer and pot; none of them names a loss (the founder's ask).
 * Version: 0.1.4 (2026-11-14: the dashboard; 0.1.3, Sprint 34's review: a voucher's part; 0.1.2, the creator's share, not a fixed 1%; 0.1.1, the way
 *          to My campaigns)
 * Sprint:  12 (site: my entries and campaign states); 34
 */
export const MINE = {
  /** The eyebrow above the title (the approved prototype's my entries). */
  kicker: "Your wallet · devnet",
  title: "My entries",
  intro: "Your entries, results and payouts, read from the chain.",
  /** The way to "My campaigns", under the intro. */
  campaignsLead: "Open a campaign and keep its tier's share of its entries when the pot splits:",
  campaignsLink: "My campaigns",
  connect: "Connect a wallet to see its entries, results and payouts.",
  loading: "Reading your entries from the chain…",
  failed: "Can't reach Solana right now. Your entries could not be read; try again in a moment.",
  staleRead: "Can't reach Solana right now. What you see is from the last successful read.",
  retry: "Try again",
  empty: "This wallet has no entries yet.",
  browse: "Browse campaigns",
  received: "Received",
  waiting: "Waiting for payout",
  waitingNote:
    "Waiting counts what the program will send this wallet once someone sends it: entries, the creator's share and returned prizes.",
  receivedNote:
    "Received counts only what the program's settlement events show was sent to this wallet: payouts, refunds, the creator's share, and returned prizes and opening fees. The account deposit an entry opens, which comes back with it, is not counted.",
  readingHistory: "Reading this wallet's history: settled entries and what it received are still being added.",
  coverage: (n: number) => `History read from this wallet's last ${n} transactions on-chain.`,
  complete: (n: number) =>
    `History read from ${n === 1 ? "this wallet's only transaction" : `all ${n} of this wallet's transactions`} on-chain.`,
  older: "Read older transactions",
  readingOlder: "Reading…",
  unreadable: (n: number) =>
    `${n} ${n === 1 ? "transaction" : "transactions"} could not be read now: amounts in them are missing from the totals until a later read.`,
  apiDown: "The campaign list is unavailable now, so only campaigns found in this wallet's history are shown.",
  closedAccount: "Settled",
  closedText: "Every payout went out and the campaign's account was closed.",
  youEntered: (sides: string) => `You entered ${sides}`,
  /** The part a voucher paid (Sprint 34): the loader's, never the baker's; a refund sends it to Brot (spec §5.8). */
  byVoucher: (sol: string) =>
    `Of this, ${sol} SOL was a voucher's, not your own: a refund returns it to Brot, never to your wallet.`,
  created: "You opened this campaign",
  /** 2026-11-14: the dashboard's filters, orders and biggest win (dashboard.ts); no word for an entry that won nothing. */
  filtersLabel: "Show",
  filters: {
    all: "All",
    live: "Live",
    waiting: "Waiting for payout",
    paid: "Paid to you",
    refunded: "Refunded",
  },
  sortLabel: "Sort",
  sorts: { latest: "Latest", pot: "Biggest pot", win: "Biggest win" },
  noneHere: "Nothing here yet.",
  showAll: "Show all",
  bestWin: "Biggest win",
  bestWinNote: (amount: string, unit: string) => `${amount} ${unit} received on`,
  /** Sprint 49: `names`, a kind 19 row's answers (never YES or NO there); YES and NO on every other kind. */
  answer: (outcome: "Yes" | "No" | "Void", names = { yes: "YES", no: "NO" }) =>
    outcome === "Void" ? "Voided" : `Answer: ${outcome === "Yes" ? names.yes : names.no}`,
  pot: (amount: string, unit: string) => `Pot ${amount} ${unit}`,
} as const;

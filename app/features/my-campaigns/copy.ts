/**
 * Purpose: the words of "My campaigns" (D-m vocabulary; English per L-01): the wallet prompt, the invitation a wallet
 *          that never opened a campaign reads (what opening costs, what the creator gets and when it gets nothing, as
 *          the fee page says it: the tier's share of all the entries when the pot splits, in SOL, in the config's own
 *          terms once read), the creator's three figures, its periods (UTC) and their chart, each campaign's entries,
 *          prize and share, and a live campaign's countdown. An example is called an example; nothing is promised. The
 *          periods' last line is "Net", what came back minus what opening cost: P1 §4.6's copy rule keeps the words of
 *          gain off the site, and it is often below zero. No rate is written here (Sprint 34): each is passed in.
 * Version: 0.3.0 (Sprint 34: the tiers' and the campaign's rates; 0.2.1, the team panel's chart and tabs)
 * Sprint:  the creator's page (after Sprint 19's creation box); 34
 */
import { pct } from "../entry/copy";

/** The config's tiers as the page says them (home/copy.ts `tierSpans`); `null` until the config is read. */
type Spans = { price: string; prize: string } | null;

export const MC = {
  /** The eyebrow above the title, as on "My entries". */
  kicker: "Your wallet · devnet",
  title: "My campaigns",
  intro: "The campaigns this wallet opened, the entries in their pots and your creator share, read from the chain.",
  connect: "Connect a wallet to see the campaigns it opened.",
  connectText: "There's nothing to sign up for: campaigns are read from the chain by the wallet's address.",
  loading: "Reading your campaigns from the chain…",
  failed: "Can't reach Solana right now. Your campaigns could not be read; try again in a moment.",
  staleRead: "Can't reach Solana right now. What you see is from the last successful read.",
  retry: "Try again",
  apiDown: "The campaign list is unavailable now, so only campaigns found in this wallet's history are shown.",
  readingHistory: "Looking through this wallet's history for campaigns it opened that are already closed…",
  open: "Open a campaign",
  openAnother: "Open another campaign",
  howPaid: "How the creator share is paid",

  empty: {
    title: "Open a campaign. Keep a share of its entries.",
    text: "Ask a YES or NO question that an on-chain account answers by a deadline. Your opening puts a prize in the pot, bakers enter on YES or NO, and when the pot splits the program sends your wallet your tier's share of all the entries. There is no cap on the pot.",
    say: "Pick a question. I'll read the answer.",
    stepsTitle: "How a creator's share comes in",
    steps: (t: Spans) =>
      [
        [
          "Pick what the chain reads",
          "A price, a token's supply, a pool, a launch curve: you choose the account and the target, the site writes the sentence, and the program reads the answer.",
        ],
        [
          "Put up the prize",
          t
            ? `Opening costs ${t.price} in SOL at the SOL/USD price, by tier: Loaf, Batch or Bakery. ${t.prize} of it goes into the pot as a prize on neither side; Brot keeps the rest.`
            : "Opening costs your tier's price in SOL at the SOL/USD price: Loaf, Batch or Bakery. The tier's prize share goes into the pot as a prize on neither side; Brot keeps the rest.",
        ],
        [
          "Bakers enter, you keep your share",
          "Every entry grows the pot. When YES or NO wins and the losing side can pay it and Brot's fee, your tier's share of all the entries goes to your wallet.",
        ],
      ] as const,
    example: (entered: string, share: string, shareBps: number) =>
      `An example, not a promise: bakers enter ${entered} SOL in all and the pot splits; at a ${pct(shareBps)} share, yours is ${share} SOL.`,
    fineTitle: "Before you open",
    /** `shareBps`: the first tier's share, from the config (or its default until read). */
    fine: (shareBps: number) =>
      [
        `At a ${pct(shareBps)} share, it matches what you paid to open only once the entries reach about ${Math.ceil(10_000 / Math.max(shareBps, 1)).toLocaleString("en-US")} times that amount.`,
        "No share when the pot is refunded (one side only, or a losing side too small) or the campaign is voided. The prize then comes back to you.",
        "The campaign's page tells bakers that whoever opened it can control the result, and shows any entry your wallet makes.",
      ] as const,
    olderNote: (n: number) =>
      `Only this wallet's last ${n} transactions were read. A campaign you opened earlier and that is already closed may be further back.`,
    older: "Read older transactions",
    readingOlder: "Reading…",
  },

  stats: {
    opened: "Campaigns opened, all time",
    openedNote: (live: number, answered: number) => `${live} live now · ${answered} answered`,
    entries: "Entries in your campaigns",
    entriesNote: "All time, YES and NO together; the prize is not counted.",
    estimate: (sol: string) => `≈ ${sol} SOL your share`,
    estimateNote: " ≈ is your share if every live pot split now: an estimate.",
    uncounted: (n: number) =>
      ` ${n} closed ${n === 1 ? "campaign is" : "campaigns are"} not counted: the account is gone once every payout went out.`,
    share: "Your share, received, all time",
    shareWaiting: (sol: string) => `${sol} SOL more waiting for payout.`,
    usdc: "In your USDC campaigns",
    usdcNote: (received: string, waiting: string) =>
      `Entered by bakers, in USDC. Your share: ${received} USDC received, ${waiting} USDC waiting for payout.`,
    shareNone: "Paid when a pot splits.",
  },

  periods: {
    title: "By period",
    hint: "UTC; weeks start on Monday",
    blocks: { day: "Today", week: "This week", month: "This month", all: "All time" },
    rows: { entries: "Entries in your campaigns", share: "Your share, received", paid: "Paid to open", net: "Net" },
    net: "Net is what came back to your wallet (your share, and a returned prize and opening fee) minus what opening cost. Account deposits are left out: they come back when a campaign closes.",
    entriesLoading: "Reading the entries by period…",
    entriesDown: "Entries by period come from the indexer, which is not answering right now.",
    unknown: (n: number) => `${n} of your campaigns ${n === 1 ? "is" : "are"} not in the indexer yet.`,
    partial: "Only the history read so far is counted: Read older transactions, below, adds the rest.",
  },
  chart: {
    measures: [
      { id: "volume", label: "Volume", title: "Volume", unit: "SOL entered into your campaigns, both sides" },
      { id: "share", label: "Your share", title: "Your share", unit: "SOL of your share received" },
      { id: "bakers", label: "Bakers", title: "Bakers", unit: "wallets that entered your campaigns" },
    ],
    periods: [
      { id: "month", label: "Month", per: "per month", running: "this month so far" },
      { id: "week", label: "Week", per: "per week", running: "this week so far" },
      { id: "day", label: "Day", per: "per day", running: "today so far" },
    ],
    shareMore: "your share received",
    caption: (running: string) => `UTC · the hatched bar is ${running}, still running.`,
  },
  clock: {
    entries: (left: string) => `Entries close in ${left}`,
    deadline: (left: string) => `Deadline in ${left}`,
    review: (left: string) => `Review ends in ${left}`,
  },

  live: "Live",
  liveHint: "Taking entries, closed for entries, or in review",
  answered: "Answered",
  answeredHint: "Result final, paid, voided or closed",
  noLive: "Nothing live right now.",
  noAnswered: "Nothing answered yet.",

  facts: { entries: "Entries", prize: "Prize", share: "Your share" },
  noEntries: "None yet",
  sides: (yes: string, no: string, unit = "SOL") => `YES ${yes} · NO ${no} ${unit}`,
  prize: {
    team: "None: team campaign",
    inPot: (sol: string, unit = "SOL") => `${sol} ${unit} in the pot, on no side`,
    back: (sol: string, unit = "SOL") => `Returns to you: ${sol} ${unit}`,
    backSent: (sol: string, unit = "SOL") => `Returned to you: ${sol} ${unit}`,
    shared: "Shared by the side that was right",
    closed: "Settled",
  },
  share: {
    team: "None: team campaign",
    live: (sol: string, unit = "SOL") => `About ${sol} ${unit} if the pot splits now (an estimate)`,
    liveEmpty: (shareBps: number) => `${pct(shareBps)} of the entries, if the pot splits`,
    none: "None: refunded or voided",
    due: (sol: string, unit = "SOL") => `${sol} ${unit} · waiting for payout`,
    reserved: (sol: string, unit = "SOL") =>
      unit === "USDC" ? `${sol} USDC · held until you open your USDC account` : `${sol} SOL · kept in the vault for you`,
    paid: (sol: string, unit = "SOL") => `${sol} ${unit} · sent to your wallet`,
    closed: (sol: string, unit = "SOL") => `${sol} ${unit} received`,
    closedNone: "None in the history read",
  },
  closedAccount: "Settled",
} as const;

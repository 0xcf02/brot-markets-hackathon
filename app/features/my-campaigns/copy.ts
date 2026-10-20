/**
 * Purpose: the words of "My campaigns" (D-m vocabulary; English per L-01): the wallet prompt, the invitation a wallet
 *          that never opened a campaign reads (what opening costs, what the creator gets and when it gets nothing, as
 *          BP v0.0.4 and the fee page say it: 1% of all the entries when the pot splits, in SOL), the creator's three
 *          figures, its periods (UTC) and their chart, each campaign's entries, prize and 1%, and a live campaign's
 *          countdown. An example is called an example; nothing is promised. The periods' last line is "Net", what came
 *          back minus what opening cost: P1 §4.6's copy rule keeps the words of gain off the site, and it is often
 *          below zero.
 * Version: 0.2.1 (the team panel's chart and tabs; 0.2.0, the periods, the estimate and the countdown)
 * Sprint:  the creator's page (after Sprint 19's creation box)
 */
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
  howPaid: "How the 1% is paid",

  empty: {
    title: "Open a campaign. Keep 1% of its entries.",
    text: "Ask a YES or NO question that an on-chain account answers by a deadline. Your opening puts a prize in the pot, bakers enter on YES or NO, and when the pot splits the program sends your wallet 1% of all the entries. There is no cap on the pot.",
    say: "Pick a question. I'll read the answer.",
    stepsTitle: "How a creator's 1% comes in",
    steps: [
      [
        "Pick what the chain reads",
        "A price, a token's supply, a pool, a launch curve: you choose the account and the target, the site writes the sentence, and the program reads the answer.",
      ],
      [
        "Put up the prize",
        "Opening costs US$500 in SOL at Pyth's price. 90% goes into the pot as a prize on neither side; Brot keeps 10%.",
      ],
      [
        "Bakers enter, you keep 1%",
        "Every entry grows the pot. When YES or NO wins and the losing side can pay it and Brot's 10%, 1% of all the entries goes to your wallet.",
      ],
    ] as const,
    example: (entered: string, share: string) =>
      `An example, not a promise: bakers enter ${entered} SOL in all and the pot splits; your 1% is ${share} SOL.`,
    fineTitle: "Before you open",
    fine: [
      "Your 1% matches what you paid to open only once the entries reach 100 times that amount.",
      "No 1% when the pot is refunded (one side only, or a losing side too small) or the campaign is voided. The prize then comes back to you.",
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
    estimate: (sol: string) => `≈ ${sol} SOL your 1%`,
    estimateNote: " ≈ is your 1% if every live pot split now: an estimate.",
    uncounted: (n: number) =>
      ` ${n} closed ${n === 1 ? "campaign is" : "campaigns are"} not counted: the account is gone once every payout went out.`,
    share: "Your 1%, received, all time",
    shareWaiting: (sol: string) => `${sol} SOL more waiting for payout.`,
    shareNone: "Paid when a pot splits.",
  },

  periods: {
    title: "By period",
    hint: "UTC; weeks start on Monday",
    blocks: { day: "Today", week: "This week", month: "This month", all: "All time" },
    rows: { entries: "Entries in your campaigns", share: "Your 1%, received", paid: "Paid to open", net: "Net" },
    net: "Net is what came back to your wallet (your 1%, and a returned prize and opening fee) minus what opening cost. Account deposits are left out: they come back when a campaign closes.",
    entriesLoading: "Reading the entries by period…",
    entriesDown: "Entries by period come from the indexer, which is not answering right now.",
    unknown: (n: number) => `${n} of your campaigns ${n === 1 ? "is" : "are"} not in the indexer yet.`,
    partial: "Only the history read so far is counted: Read older transactions, below, adds the rest.",
  },
  chart: {
    measures: [
      { id: "volume", label: "Volume", title: "Volume", unit: "SOL entered into your campaigns, both sides" },
      { id: "share", label: "Your 1%", title: "Your 1%", unit: "SOL of your 1% received" },
      { id: "bakers", label: "Bakers", title: "Bakers", unit: "wallets that entered your campaigns" },
    ],
    periods: [
      { id: "month", label: "Month", per: "per month", running: "this month so far" },
      { id: "week", label: "Week", per: "per week", running: "this week so far" },
      { id: "day", label: "Day", per: "per day", running: "today so far" },
    ],
    shareMore: "your 1% received",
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

  facts: { entries: "Entries", prize: "Prize", share: "Your 1%" },
  noEntries: "None yet",
  sides: (yes: string, no: string) => `YES ${yes} · NO ${no} SOL`,
  prize: {
    team: "None: team campaign",
    inPot: (sol: string) => `${sol} SOL in the pot, on no side`,
    back: (sol: string) => `Returns to you: ${sol} SOL`,
    backSent: (sol: string) => `Returned to you: ${sol} SOL`,
    shared: "Shared by the side that was right",
    closed: "Settled",
  },
  share: {
    team: "None: team campaign",
    live: (sol: string) => `About ${sol} SOL if the pot splits now (an estimate)`,
    liveEmpty: "1% of the entries, if the pot splits",
    none: "None: refunded or voided",
    due: (sol: string) => `${sol} SOL · waiting for payout`,
    reserved: (sol: string) => `${sol} SOL · kept in the vault for you`,
    paid: (sol: string) => `${sol} SOL · sent to your wallet`,
    closed: (sol: string) => `${sol} SOL received`,
    closedNone: "None in the history read",
  },
  closedAccount: "Settled",
} as const;

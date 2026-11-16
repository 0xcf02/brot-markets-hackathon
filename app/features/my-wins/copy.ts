/**
 * Purpose: the words of "My wins" (2026-11-14): the page's head, its figures, each win's lines and the way into its
 *          Victory Screen, and what the page says before a first win. The amount a win adds is "Amount won", as the
 *          Victory Screen says it, and in no other word.
 * Version: 0.1.0
 * Sprint:  12 (site: my entries and campaign states), outside the roadmap, 2026-11-14
 */
export const WINS = {
  kicker: "Your wallet · devnet",
  title: "My wins",
  intro: "Every entry that paid this wallet more than it put in. Open one to see its Victory Screen again.",
  connect: "Connect a wallet to see its wins.",
  loading: "Reading your wins from the chain…",
  readingHistory: "Reading this wallet's history: older wins are still being added.",
  count: "Wins",
  countNote: "Entries paid more than they put in, settled on-chain.",
  won: "Amount won",
  wonNote: "What came back over what went in, added across your wins.",
  empty: "No wins yet.",
  emptyText: "When an entry pays more than you put in, it shows here, with its Victory Screen.",
  browse: "Browse campaigns",
  /** One win's lines. */
  answered: (side: string, day: string | null) => (day ? `${side} won · ${day}` : `${side} won`),
  youHad: (sides: string) => `You had ${sides}`,
  flow: (entered: string, received: string) => `${entered} in → ${received} back`,
  open: "See your win",
  artAlt: (coin: string) => `Baked handing out ${coin} coins`,
} as const;

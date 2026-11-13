/**
 * Purpose: the creation box's short words (the founder's /open redesign, 2026-11-12: "tirar todo esse copy"): one line
 *          where the box said a paragraph, and the name of each "i" that keeps the paragraph one tap away. The long
 *          words stay where they were (copy.ts, copy-money.ts, copy-v5.ts) and fill the bubbles; every mandatory notice
 *          keeps its own words, in full, in the review sheet before signing. Rates come in as arguments, never written.
 * Version: 0.1.0
 * Sprint:  outside the roadmap: the /open redesign (2026-11-12)
 */
export const SHORT = {
  lede: "Earn your tier's share of every entry, YES or NO.",
  about: (what: string) => `About ${what}`,
  soon: "Soon",
  searchPlaceholder: "What should the chain answer? Try: BTC 120k in 30 days",
  asset: "Asset",
  assetHint: "Pyth prices, read live",
  allFeeds: (n: number) => `All ${n}`,
  fewerFeeds: "Fewer",
  /** The target's "i" names it apart from the field's own label, so the label names one thing only. */
  theTarget: "the target",
  duration: "Duration",
  deadline: (utc: string) => `${utc} UTC`,
  closes: (utc: string) => `entries close ${utc} UTC`,
  deadlineTip: "Date and time are in your time zone.",
  tier: "Tier",
  compare: "Compare tiers",
  /** After the tier's own rate, in bold: "85% to the pot", "1% of entries to you". */
  toPot: "to the pot",
  toYou: "of entries to you",
  credit: "Use a Levain credit",
  potIn: "Pot in",
  opening: (usd: string) => `Opening · ${usd}`,
  devnet: "Test SOL only, no real value · not audited",
  devnetTip: "paying on devnet",
  rule: {
    oneSided: "One side only, or too small a losing side: every entry back.",
    voided: "Every entry back; the prize back to you.",
    voidedTeam: "Every entry back.",
    noEntry: "The prize back to you; Brot keeps the opening fee.",
    who: "No human. The program reads the account.",
  },
  money: {
    prize: "Prize in the pot",
    cut: "Brot's cut",
    cutValue: (pct: string) => `${pct} of the losing side`,
    share: "Your share",
    shareValue: (pct: string | null) => (pct ? `${pct} of entries` : "None"),
    line: "No cap on the pot · the opening can't be taken back",
  },
  inList: "In the list",
  inListWhen: "shows once every field is filled",
} as const;

/**
 * Purpose: the words of a USDC campaign's screens and of the co-creator opening (Sprint 37b; V5-PROGRAM-SPEC sections
 *          5.13 and 5.14), in the campaign's vocabulary: a campaign, its pot, an entry, a baker, a creator and its
 *          co-creator, YES/NO; the currency named only as a campaign's. Every screen here is hidden while its switch
 *          is off. Since 2026-11-11 in the brand's voice (docs/product/BRAND.md §3: short sentences, one fact each,
 *          no machinery on screen: no "price read", no "token account", no "escrow"), with the credit opening's note
 *          and the devnet faucet's line.
 * Version: 0.1.0 (the copy pass; 0.0.1, Sprint 37b [PROP])
 * Sprint:  37b (the site in USDC and the co-creator opening, switched off); 2026-11-11 (the USDC switch on devnet)
 */

export const CURRENCY = {
  legend: "Currency of the pot",
  sol: "SOL",
  usdc: "USDC",
  solNote: "Entries, the prize and every payout are in SOL.",
  usdcNote:
    "Entries, the prize and every payout are in USDC. The tier costs its US$ price in USDC. Rents and the network fee stay in SOL.",
  usdcCreditNote:
    "Entries and every payout are in USDC. The credit pays the opening. Rents and the network fee stay in SOL.",
  /** The campaign header's tag, where no amount says the currency (a house campaign's header names none). */
  tag: "Pot in USDC",
} as const;

export const USDC_OPEN = {
  charge: (units: string) => `${units} USDC`,
  charged: (units: string) => `Charged ${units} USDC, the tier's exact price.`,
  chargeNote: (usd: string) => `US$${usd} in USDC, from your USDC account to the campaign's.`,
  prize: (pct: string) => `Prize (${pct} of the tier)`,
  fee: (pct: string) => `Opening fee (${pct})`,
  rentNote:
    "The campaign's accounts and its question marker, in SOL. Their rent comes back to you when the campaign closes.",
  needsUsdc: (need: string, have: string) => `This opening takes ${need} USDC. Your USDC account holds ${have} USDC.`,
  /** Why a USDC account cannot pay this opening (the SDK's `funds` stop), with the figures when they say it. */
  funds: (problem: string, need: string, have: string): string =>
    ({
      NoTokenAccount: `This opening takes ${need} USDC. This wallet has no USDC account yet.`,
      TokenAccountFrozen: "Your USDC account is frozen by its issuer. No opening can be paid from it.",
      WrongMint: "That account holds another token, not the USDC a campaign is opened in.",
      NotEnoughUnits: `This opening takes ${need} USDC. Your USDC account holds ${have} USDC.`,
    })[problem] ?? `This opening takes ${need} USDC. Your USDC account cannot pay it.`,
} as const;

export const USDC_ENTRY = {
  closedHere: "USDC entries are closed on this site for now. The pot and the payouts stay shown here, in USDC.",
  amount: "Your entry",
  unit: "USDC",
  minimum: (min: string) => `Smallest entry: ${min} USDC.`,
  belowMinimum: (min: string) => `Below the smallest entry (${min} USDC).`,
  notAmount: "Type an amount in USDC, like 25 or 12.50.",
  balance: (units: string) => `Your USDC account holds ${units} USDC.`,
  noAccount: "This wallet has no USDC account yet.",
  rents: (sol: string) => `Plus ${sol} SOL of account rent, back when the campaign settles, and the network fee in SOL.`,
  ifWins: (side: string, units: string) => `If ${side} wins: est. ${units} USDC back for this entry.`,
  alone: (other: string) => `No entry on ${other} yet. If nobody joins it, your entry comes back whole.`,
  review: "Review entry",
} as const;

/** An added prize on a USDC campaign (2026-11-11): US$1 is 1 USDC, from the sponsor's own USDC account. */
export const USDC_PRIZE = {
  creatorLead: (min: bigint) =>
    `As this campaign's creator you can add your own prize, from US$${min.toString()} (its minimum entry) up.`,
  note: "You pay it in USDC from your USDC account: US$1 is 1 USDC. The prize record's rent and the network fee are in SOL.",
  /** Why a USDC account cannot pay this prize (the SDK's `funds` stop), in a prize's words, not an entry's. */
  funds: (problem: string, need: string, have: string): string =>
    ({
      NoTokenAccount: "This wallet has no USDC account for this campaign. Open one in your wallet first.",
      TokenAccountFrozen: "Your USDC account is frozen by its issuer. No prize can be paid from it.",
      WrongMint: "That account holds another token, not this campaign's USDC.",
      NotEnoughUnits: `This prize takes ${need} USDC. Your USDC account holds ${have} USDC.`,
    })[problem] ?? "Your USDC account cannot pay this prize.",
} as const;

/** Devnet only (the same gate as "Get devnet SOL"): where a wallet has too little for the entry. */
export const USDC_FAUCET = {
  short: "Your USDC account holds less than this entry.",
  note: "On devnet the test currency is free, from Circle's faucet.",
  link: "Get devnet USDC",
} as const;

export const USDC_REVIEW = {
  youPay: "Your entry",
  turbo: "Turbo, on top",
  rents: "Account rents, back at settlement",
  fee: "Network fee, at most",
  total: (units: string, sol: string) => `${units} USDC from your USDC account, and ${sol} SOL from your wallet`,
  sign: (units: string) => `Sign in wallet · ${units} USDC`,
  walletShows: "Your wallet should show these USDC leaving your USDC account, and the SOL above for rents and the fee.",
  bytes: "What the wallet signs, read from its bytes",
  funds: {
    NoTokenAccount: "This wallet has no USDC account for this campaign. Open one in your wallet first.",
    TokenAccountFrozen: "Your USDC account is frozen by its issuer. No entry can be paid from it.",
    WrongMint: "That account holds another token, not this campaign's USDC.",
    NotEnoughUnits: "Your USDC account holds less than this entry and its Turbo.",
  } as Record<string, string>,
} as const;

export const ESCROW = {
  title: "Held for you",
  held: (units: string) =>
    `${units} USDC of your payout is held for you. Your USDC account was frozen, or no longer yours, when the campaign paid.`,
  frozen: "Its issuer froze what is held. It can be released once thawed.",
  how: "Release it once your USDC account can take it again. You sign, and all of it moves there.",
  button: "Release to my USDC account",
  other: "Your USDC account here is frozen or no longer yours. Release to another USDC account you own (its address)",
  buttonOther: "Release to that USDC account",
} as const;

export const OPEN_ACCOUNT = {
  title: "Open your USDC account",
  text: "A payout of this campaign is held for you. Your wallet has no USDC account for it, and Brot never opens one for you. Opening it costs about 0.002 SOL of rent, and the account stays yours. The payout follows at the next payout run.",
  button: "Open my USDC account",
  held: "Held until you open your USDC account (below)",
} as const;

export const FEES_USDC =
  "A USDC campaign takes the same percentages, in USDC. The tier costs its US$ price in USDC. Every entry, prize, fee and payout of that campaign is in USDC. Only rents and the network fee are in SOL.";

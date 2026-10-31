/**
 * Purpose: the words of a USDC campaign's screens and of the co-creator opening (Sprint 37b; V5-PROGRAM-SPEC sections
 *          5.13 and 5.14), in the campaign's vocabulary: a campaign, its pot, an entry, a baker, a creator and its
 *          co-creator, YES/NO; the currency named only as a campaign's. Every screen here is hidden while its switch
 *          is off. [PROP] wording, for the copy owner.
 * Version: 0.0.1
 * Sprint:  37b (the site in USDC and the co-creator opening, switched off)
 */

export const CURRENCY = {
  legend: "Currency of the pot",
  sol: "SOL",
  usdc: "USDC",
  solNote: "Entries, the prize and every payout in SOL.",
  usdcNote:
    "Entries, the prize and every payout in USDC; the tier's price is its US$ amount in USDC, with no price read. The rents and the network fee stay in SOL.",
} as const;

export const USDC_OPEN = {
  charge: (units: string) => `${units} USDC`,
  charged: (units: string) => `Charged ${units} USDC, the tier's exact price, with no price read.`,
  chargeNote: (usd: string) => `US$${usd} in USDC, from your USDC account into the campaign's own token account.`,
  prize: (pct: string) => `Prize (${pct} of the tier)`,
  fee: (pct: string) => `Opening fee (${pct})`,
  rentNote:
    "The campaign, its vaults and its question marker, in SOL: back to you when the campaign closes. The campaign's token account is one of them.",
  needsUsdc: (need: string, have: string) =>
    `This opening takes ${need} USDC from your USDC account, which holds ${have} USDC.`,
} as const;

export const USDC_ENTRY = {
  closedHere:
    "Entries in USDC are not open on this site right now. This campaign's pot and payouts stay readable here, in USDC.",
  amount: "Your entry",
  unit: "USDC",
  minimum: (min: string) => `The smallest entry in this campaign is ${min} USDC.`,
  belowMinimum: (min: string) => `Below this campaign's smallest entry (${min} USDC).`,
  notAmount: "Type an amount in USDC, like 25 or 12.50.",
  balance: (units: string) => `Your USDC account holds ${units} USDC.`,
  noAccount: "This wallet has no USDC account for this campaign's currency yet.",
  rents: (sol: string) => `Plus ${sol} SOL of account rent, back when the campaign settles, and the network fee in SOL.`,
  ifWins: (side: string, units: string) => `If ${side} wins: est. ${units} USDC back for this entry.`,
  alone: (other: string) => `No entry on ${other} yet: if nobody joins it, your entry comes back whole.`,
  review: "Review entry",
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
    NoTokenAccount: "This wallet has no USDC account in this campaign's currency: open one in your wallet first.",
    TokenAccountFrozen: "Your USDC account is frozen by its issuer: no entry can be paid from it.",
    WrongMint: "Your USDC account holds another token than this campaign's.",
    NotEnoughUnits: "Your USDC account holds less than this entry and its Turbo.",
  } as Record<string, string>,
} as const;

export const ESCROW = {
  title: "Held for you",
  held: (units: string) =>
    `${units} USDC of your payout is held for you in an escrow: your USDC account was frozen, or no longer yours, when the campaign paid it.`,
  frozen: "The escrow itself is frozen by its issuer: it can be released once it is thawed.",
  how: "Release it to your USDC account once that account can take it again: you sign, and every unit in the escrow moves to it.",
  button: "Release to my USDC account",
  other: "Your USDC account here is frozen or no longer yours: release to another USDC account of your own (its address)",
  buttonOther: "Release to that USDC account",
} as const;

export const OPEN_ACCOUNT = {
  title: "Open your USDC account",
  text: "A payout of this campaign is held for you: your wallet has no USDC account in this campaign's currency, and Brot never opens one for you. Open it (about 0.002 SOL of rent, paid by you; the account stays yours). Held payouts are checked again at each payout run, so yours follows at the next run after your account exists.",
  button: "Open my USDC account",
  held: "Held until you open your USDC account (below)",
} as const;

export const FEES_USDC =
  "A USDC campaign takes the same percentages, in USDC: the tier's price is its US$ amount in USDC, and every entry, prize, fee and payout of that campaign is in USDC; only the rents and the network fee are in SOL.";

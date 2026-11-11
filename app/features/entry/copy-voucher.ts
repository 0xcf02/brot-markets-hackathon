/**
 * Purpose: the words of an entry paid with a voucher (V5-PROGRAM-SPEC 1.0.5 §5.8; Sprint 34; D-m vocabulary): the
 *          whole voucher becomes the entry, its amount never comes back as SOL (on a refund its part goes to Brot), and
 *          Turbo, if added, is paid from the baker's own SOL; and why none is prepared while an earlier entry is checked.
 * Version: 0.1.1 (the review round: the pending entry; 0.1.0, built)
 * Sprint:  34 (the site for v5)
 */
export const VOUCHER = {
  title: "Pay with a voucher",
  lead: "The whole voucher becomes your entry in this campaign. If your side wins, your payout comes to your wallet as usual; the voucher's own amount never comes back as SOL: if the pot is refunded, the voucher's part goes to Brot.",
  pick: "Voucher",
  option: (sol: string, until: string) => `${sol} SOL, until ${until}`,
  side: "Side",
  turbo: "Add Turbo, paid from your own SOL",
  button: (side: string) => `Review the entry on ${side}`,
  pending:
    "An earlier entry from this wallet in this campaign is still being checked. Wait until the entry panel says it landed or expired before paying with a voucher.",
} as const;

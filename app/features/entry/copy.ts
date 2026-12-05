/**
 * Purpose: the entry panel's words (BR-12, BR-27; D-m vocabulary): the panel, the five notices a baker reads before
 *          signing (the estimate, a large entry, the lock, the fee, devnet), the sheet "Check before you sign", and the
 *          signing steps. The lock notice is the founder's L-03 text, verbatim (2026-10-10), its last sentence since
 *          D3 of 2026-11-01 (Brot's service sends the payouts after the review window, anyone can too, no time
 *          promised); changing it is the founder's decision. English, per L-01. Failures have their own file
 *          (copy-failures.ts).
 * Version: 0.5.0 (Sprint 34: the public line says the labels and that every wallet that enters is on the leaderboard
 *          with its correct calls only, by the founders' 2026-10-29 decision [AC: the lawyer's wording]; 0.4.0, the
 *          sheet's redesign of 2026-10-15, with L-03 split in its two sentences, word for word; 0.3.1, the
 *          founder's answer 9a: a winning entry "can appear" on the leaderboard, since answer 3a leaves some unscored;
 *          0.3.0, Sprint 13: the too-small refund before signing, the leaderboard in the first-entry line)
 * Sprint:  11 (site: campaign page and entry); 12; 13; 34
 */

/**
 * L-03, approved by the founder on 2026-10-10; its last sentence since Ronaldo's decision of 2026-11-01 (D3: the v5
 * keeper settles from day one, `KEEPER_SETTLE=on`), which replaced the devnet wording of Sprint 12 (answer 2a). Do not
 * edit without a new founder decision.
 */
export const LOCK_NOTICE =
  "Your entry stays locked until the campaign ends. You cannot take it out before then. Payouts go to your wallet after the result is read; Brot's service sends them after the review window, and anyone can send them too, with no time promised.";

/** Basis points as a short percentage: 1,000 → "10%", 150 → "1.5%". */
export const pct = (bps: number): string => `${(bps / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}%`;

export const NOTICES = {
  /** The panel folds the notes under this line (Ronaldo, 2026-10-11); the sheet before signing shows them all. */
  readBefore: "Read before you enter",
  estimate:
    "Estimate, not a promise: it is net of Brot's fee and the creator's share, and it changes with every entry until entries close.",
  largeEntry: "Your own entry counts in the pot: the more you put on a side, the lower that side's return per 1.",
  largeEntryNumbers: (small: string, mine: string) =>
    `Est. ${small} per 1 for a minimum entry, ${mine} per 1 with yours.`,
  /** `house`: a house campaign, whose recorded share is Brot's house share (collect_fee), not a creator's (Sprint 36). */
  fee: (feeBps: number, creatorShareBps: number, house = false) =>
    house
      ? `Brot keeps ${pct(feeBps)} of the losing side, and its house share of ${pct(creatorShareBps)} of the entries: a house campaign has no creator.`
      : `Brot keeps ${pct(feeBps)} of the losing side. ${creatorShareBps > 0 ? `The creator gets ${pct(creatorShareBps)} of the entries.` : "This campaign has no creator share."}`,
  oneSided: (oneSidedFeeBps: number) =>
    `If only one side has entries when they close, or the losing side is too small to pay the fees, every entry is refunded: the first wallet in full, the others less ${pct(oneSidedFeeBps)}.`,
  devnet: "Solana devnet: entries use test SOL, which has no real value. The program is not audited yet.",
  lock: LOCK_NOTICE,
} as const;

export const PANEL = {
  title: "Join this campaign",
  closes: (when: string) => `Entries close ${when}`,
  sideGroup: "Side",
  perOne: (value: string) => `est. ${value} per 1`,
  refundIfAlone: "refund if alone",
  amountLabel: "Amount (SOL)",
  balance: (sol: string) => `Balance ${sol} SOL`,
  balanceUnknown: "Balance …",
  connectToSee: "Connect to see your balance",
  max: "Max",
  minimumHelp: (min: string) => `Minimum ${min} SOL.`,
  amountInvalid: "Write the amount in SOL, like 0.5.",
  belowMinimum: (min: string) => `The minimum entry for this campaign is ${min} SOL.`,
  fromLink: "This came from the link you opened. Check the side and the amount before you sign.",
  enterAmount: "Enter an amount to see the estimate.",
  ifWins: (side: string, back: string, amount: string) =>
    `If ${side} wins: est. ${back} SOL back on your ${amount} SOL`,
  ifLoses: (other: string) => `If ${other} wins: 0 SOL back.`,
  onesided: (other: string, back: string) => `If ${other} stays empty: est. ${back} SOL back`,
  tooSmall: (other: string, oneSidedFeeBps: number) =>
    `The ${other} side is too small to pay the fees. If entries closed now, the pot would not split: every entry would come back, less ${pct(oneSidedFeeBps)} for all but the first wallet.`,
  onesidedSub: (first: boolean, other: string, oneSidedFeeBps: number) =>
    `${first ? "No fee: you would be the first wallet." : `A ${pct(oneSidedFeeBps)} fee; the first wallet pays none.`} If someone joins ${other}, the winners split the pot.`,
  rentFirst: (rent: string) =>
    `First entry here: + ${rent} SOL for the accounts it opens, returned when the campaign settles.`,
  rentAgain: (rent: string) => `+ ${rent} SOL for this entry's record, returned when the campaign settles.`,
  connect: "Connect",
  noWallet: "No installed wallet found",
  connecting: "Connecting…",
  faucet: "Get devnet SOL",
  noSol: "You need devnet SOL to join. It is free from the faucet and worth nothing.",
  paused: "Entries are paused",
  waitingPrice: "Waiting for a fresh price",
  review: "Review entry",
  preparing: "Checking the campaign and your entry…",
  notTaken: "Entries are not taken on this site right now. The campaign, its proof and its payouts stay visible.",
} as const;

/**
 * L-03 in its two sentences, for the sheet's "Before you enter" list (the redesign of 2026-10-15): the same words, each
 * with a bold lead. Joined with a space they are LOCK_NOTICE exactly (tests/site/notices.test.ts).
 */
export const LOCK_LINES = [
  ["Your entry stays locked until the campaign ends.", "You cannot take it out before then."],
  [
    "Payouts go to your wallet after the result is read;",
    "Brot's service sends them after the review window, and anyone can send them too, with no time promised.",
  ],
] as const;

/** A notice's lead and the rest, split after its first colon so the lead can be bold; the words do not change. */
export function leadOf(text: string): readonly [string, string] {
  const at = text.indexOf(": ");
  return at < 0 ? ["", text] : [text.slice(0, at + 1), text.slice(at + 2)];
}

/** The sheet "Check before you sign", in the redesign of 2026-10-15 (the founder's mockup, 1a). */
export const SHEET = {
  title: "Check before you sign",
  campaign: (id: string) => `Campaign #${id.length > 10 ? `${id.slice(0, 4)}…${id.slice(-4)}` : id}`,
  campaignId: "campaign id",
  yourSide: "Your side",
  youPay: "You pay",
  rentBack: (rent: string) => `${rent} SOL of it is rent, back at settlement`,
  ifWins: (side: string) => `If ${side} wins, est.`,
  ifEmpty: (other: string) => `If ${other} stays empty, est.`,
  times: (perOne: string) => `${perOne}× your entry`,
  addsTo: (total: string) => `Adds to the ${total} SOL you already have here.`,
  tooSmall: (other: string) =>
    `The ${other} side is too small to pay the fees: if entries closed now, the pot would not split and this entry would be refunded. The floor in the details is the program's own estimate, which assumes the pot splits.`,
  moves: "Your entry moves the payout",
  cost: "Cost breakdown",
  entryOn: (side: string) => `Entry on ${side}`,
  rentTag: "Returned at settlement",
  feeMax: "Network fee (at most)",
  beforeYouEnter: "Before you enter",
  payouts: "How payouts work",
  feeTile: "of the losing side to Brot",
  creatorTile: "of the entries to the creator",
  houseTile: "of the entries to Brot, its house share",
  refunds: "Refunds:",
  details: "Transaction details",
  soFar: "Your entry so far",
  guardNote: (total: string) =>
    `This entry goes in only if your entry is still ${total} SOL when it lands, so this transaction cannot go in twice.`,
  floor: "Lowest estimate you accept",
  floorNote:
    "If other entries go in first and the estimate falls below this, the program refuses the entry. Later entries can still lower it.",
  rents: "Account rents",
  rentsNote: "Returned when the campaign settles.",
  fee: "Network fee",
  program: "Program",
  bytes: "What you sign, read from the transaction's bytes",
  notKept:
    'This browser does not keep data for this page. If it closes before your wallet answers, check "Your entry" here before you try again.',
  refreshed: "Prepared again: the network moved on while this was open. Check it again before you sign.",
  public:
    "Entries are public and permanent: anyone can see this wallet's entries on-chain. The site labels an entry by the campaign's creator, a sponsor, a seeder or a house key. Every wallet that enters appears on the public leaderboard, with its correct calls only: no amounts, no losses, no Crumbs.",
  walletShows: "Your wallet should show",
  walletDiffers: "If it shows something different, reject it.",
  back: "Back",
  sign: (amount: string) => `Sign ${amount} SOL in wallet`,
  readying: "Preparing for your wallet…",
} as const;

export const STEPS = {
  title: "Signing your entry",
  wallet: "Approve in your wallet.",
  confirming: "Sent. Confirming on devnet…",
  checking: "Checking whether your entry landed…",
  checkingNote:
    "Your wallet gave no answer. This page checks until the transaction can no longer land, then tells you, so an entry cannot go in twice.",
  blocksLeft: (left: string) => `About ${left} blocks until it expires.`,
  keepOpen: "Keep this page open.",
} as const;

export const DONE = {
  title: "You're in",
  text: (side: string, amount: string) => `${side} ${amount} SOL is in the pot.`,
  paidOut:
    "Your payout goes to your wallet after the result is read and the campaign's review window ends: Brot's service sends it, and anyone can send it too. No time is promised. You do not need to claim it, unless your wallet cannot hold it yet: then it waits for you to receive it.",
  transaction: "Transaction",
  landedNoSignature: "Your entry account shows the entry. The wallet did not return its signature.",
  holdsNow: (yes: string, no: string, names = { yes: "YES", no: "NO" }) =>
    `Your entry now holds ${names.yes} ${yes} SOL and ${names.no} ${no} SOL.`,
  close: "Done",
} as const;

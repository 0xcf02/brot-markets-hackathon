/**
 * Purpose: the words of an opening's sheet, from "Review and sign" to the campaign's link (spec 3.12 of Sprint -1; A-3;
 *          T17; D-m vocabulary; English per L-01): "Check before you sign" with every argument the transaction carries,
 *          the signing steps, the opened campaign, the retried opening that finds its campaign already open, the
 *          recent opening found when this browser kept no record, and one message for each way an opening fails that
 *          is not a program refusal (those are copy-refusals.ts's). What a failure cost reuses the entry's lines.
 * Version: 0.3.0 (Sprint 34: the creator's entries labelled in every kind, as the flags do; 0.2.0, the Sprint 19 copy,
 *          legal and adversarial reviews)
 * Sprint:  19 (site: open a campaign); 34
 */
import type { Failure, FailureKey } from "../entry/failures";
import { USDC_OPEN } from "../usdc/copy-usdc";
import { usdcText } from "../usdc/money";

export const SHEET = {
  title: "Check before you sign",
  network: "Network",
  onNetwork: (cluster: string) => `Solana ${cluster}`,
  program: "Program",
  id: "Campaign id",
  idNote: 'Saved in this browser when you press "Sign in wallet", so a retry can\'t open it twice',
  idNotKept:
    "This browser can't keep it across a reload. If you reload, the page looks at your wallet's recent openings first.",
  kind: "Kind",
  account: "Account read",
  feed: "Feed id",
  direction: "Direction",
  target: "Target",
  targetRaw: (raw: string) => `${raw} as the program stores it`,
  epoch: "Epoch",
  deadline: "Deadline",
  closes: "Entries close",
  closesEpoch: (epoch: string) => `Or when epoch ${epoch} starts, if that comes first.`,
  opening: (usd: string) => `Opening · ${usd}`,
  openingNote: (price: string, published: string, raw: string, exponent: number) =>
    `At SOL/USD ${price}, its price minus its confidence band, published ${published} (raw ${raw}, exponent ${exponent})`,
  openingFree: "Opening",
  free: "Free (team key)",
  freeNote: "No prize, no creator share",
  prize: "Prize in the pot",
  fee: "Opening fee",
  most: "Most you'll pay (max_lamports)",
  mostNote: "The quote plus 1%: above it the program refuses",
  rent: "Rent of the three new accounts",
  rentNote: "Returned to you when the campaign is closed after its payouts",
  networkFee: "Network fee",
  total: "Total now",
  bytes: "What you sign, read from the transaction's bytes",
  walletDiffers: "If your wallet shows something different from this summary, reject it.",
  /** The legal review (M5): said before an opening, as SHEET.public is before a first entry. */
  public:
    "Openings are public and permanent: anyone can see, on-chain and on this site, that this wallet opened this campaign and what it paid. In every kind of campaign, its page also labels any entry this wallet makes in it as the creator's.",
  back: "Back",
  sign: "Sign in wallet",
  refreshed:
    "The transaction was about to expire, so the page prepared it again at the current price. Check the amounts once more.",
} as const;

export const STEPS = {
  title: "Approve in your wallet",
  wallet: (total: string, most: string) =>
    `Your wallet should show about ${total} SOL leaving this wallet, at most ${most} SOL. If it shows anything else, reject it.`,
  walletPlain: "Your wallet should ask you to approve the opening. If it shows anything you did not review, reject it.",
  confirming: "Sent. Waiting for devnet to confirm it.",
  finalizing: "Confirmed. Waiting for devnet to finalize it.",
  checking: "Checking whether your campaign opened…",
  checkingText: (blocks: string | null) =>
    `Looking it up by its id until the transaction can no longer land${blocks ? ` (${blocks} ${blocks === "1" ? "block" : "blocks"} left)` : ""}. Nothing is sent again.`,
  closable: "The id is saved: coming back looks the campaign up instead of opening it twice.",
  closableMemory:
    "This browser can't keep the id across a reload, so keep this page open until the opening is decided.",
  labels: ["Check", "Sign", "Confirm"],
} as const;

export const DONE = {
  title: "Opened. Your campaign is live.",
  final: "Finalized on devnet.",
  confirmedOnly: "Confirmed on devnet. Final confirmation is still on its way.",
  listed:
    "Its page is ready now. The list of campaigns shows it a little later, unless the team unlists it after a report; it stays open on-chain either way.",
  go: "Go to the campaign",
  charged: (sol: string, price: string) =>
    `Charged ${sol} SOL at SOL/USD ${price} (its price minus its confidence band), the price the program read.`,
} as const;

export const ALREADY = {
  title: (id: string) => `It's open: campaign ${id}`,
  text: "This campaign is already open: your first transaction landed. The opening went through once.",
  go: "Go to it",
} as const;

export const TAKEN = {
  title: "This id is taken",
  text: "Another wallet opened a campaign at the id this page drew, so yours could not open there. No opening payment was taken; if your transaction was sent, only its network fee moved. A new id is drawn when you try again.",
} as const;

export const RECENT = {
  title: "You opened a campaign recently",
  text: (id: string, ago: string | null) =>
    `This wallet opened campaign ${id} ${ago ? `${ago} ago` : "moments ago"}. If that was this campaign, go to it instead of paying again.`,
  unknownTitle: "Couldn't check this wallet's recent openings",
  unknownText:
    "Before a paid opening the page looks for one this wallet made in the last half hour, so a retry can't pay twice. It could not read them right now.",
  checkAgain: "Check again",
  anywayUnknown: "Open a new one anyway",
  /** How long ago, by the chain's clock. */
  ago: (seconds: bigint) => (seconds < 60n ? "less than a minute" : `${seconds / 60n} min`),
  go: "Go to it",
  anyway: "Open a new one",
} as const;

/** The failures that are not a program refusal, worded for an opening. */
export const FAIL: Partial<Record<FailureKey, { title: string; text: string }>> = {
  signatureRefused: { title: "You refused it in your wallet", text: "Nothing was sent." },
  transactionFailed: { title: "The transaction failed", text: "The campaign did not open." },
  networkDown: {
    title: "Can't reach Solana right now",
    text: "The page could not reach the network. Check your connection and try again.",
  },
  notLanded: {
    title: "It didn't open",
    text: "The transaction expired before it landed. Trying again reuses the same id, so it can't open twice.",
  },
  stillChecking: {
    title: "Still checking your opening",
    text: "The network stopped answering while the page checked whether your campaign opened. It may still have opened. Check again; nothing new is signed here until this one is settled.",
  },
  programUpgraded: {
    title: "Brot's program was just updated",
    text: "This page was built for the program's previous version, so it does not ask your wallet to sign. Reload the page to get the version built for the new program.",
  },
  versionUnknown: {
    title: "This page can't confirm the program's version",
    text: "The page does not know which version of Brot's program it was built for, so it does not ask your wallet to sign.",
  },
  walletChanged: {
    title: "Your wallet changed",
    text: "The connected wallet is not the one this opening was prepared for. Review it again with the wallet you want to use.",
  },
  notEnoughSol: {
    title: "Not enough SOL",
    text: "Your wallet does not hold enough SOL for the opening, the rent of the three new accounts and the network fee.",
  },
  notEnoughUsdc: {
    title: "Not enough USDC",
    text: "Your USDC account cannot pay this opening. Top it up, or open the campaign in SOL.",
  },
};

/** A failure's words when it is not a program refusal: never empty, so a failure with no line here still says so. */
export const failText = (failure: Failure): string =>
  failure.funds
    ? `${USDC_OPEN.funds(failure.funds.problem, usdcText(failure.funds.need), usdcText(failure.funds.have))} Nothing was sent.`
    : (FAIL[failure.key]?.text ?? "The campaign did not open.");

export const failTitle = (refused: boolean) => (refused ? "The program refused the opening" : "Not opened");

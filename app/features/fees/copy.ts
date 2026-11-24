/**
 * Purpose: the words of the fee page (BR-32; P1 §1.2, §3.3–§3.5, §3.7; D-m vocabulary; English per L-01): what Brot
 *          keeps, what the creator gets, the worked example, the one-sided pot, the void and where its opening fee
 *          goes (P-4), the opening's tier split, the refund policy, and rent and network fees. Brot's service sends the
 *          payouts after the review window (D3 of 2026-11-01), and no line promises a time. Every
 *          rule follows the program, the Economic Viability Rule included (2026-10-09, TP §3.4.18): a pot splits only
 *          when its losing side can pay Brot's fee and the creator's share; otherwise every entry is refunded. The page
 *          is static and reads no config (Sprint 34): the rules name the rates, and the worked example states the
 *          rates it uses, passed in (example.ts), never as every campaign's. Since Sprint 36 (lane s36f1) it says what
 *          the program does: a house campaign's share is Brot's, the Turbo fee, Brot's part of an added prize and a
 *          refunded voucher's principal are kept, and a no-entry void for Brot's cause returns the opening fee.
 * Version: 0.4.1 (Sprint 46: the void's outside causes while P-1's switch is on, FD 2026-11-24; 0.4.0, Sprint 36: what
 *          the program keeps; 0.3.0, Sprint 34: the tiers, no fixed rate or amount)
 * Sprint:  13 (site: ranking, notices and copy); 19; 34; 36; 46
 */
import { pct } from "../entry/copy";

export const FEES = {
  kicker: "Fees · in SOL",
  title: "Who keeps what",
  lead: "Brot keeps a fee on the losing side. The creator gets its tier's share of the entries. Each campaign records both rates when it opens, and its page shows them. When the losing side can pay those two, the side that was right splits the rest, prize included: your entry back plus your share of the rest. When it cannot, every entry is refunded instead.",

  keepsTitle: "What Brot keeps",
  keeps: [
    "Its fee on the losing side, when YES or NO wins and the losing side can pay the fees. The pot's fee comes only from the losing side.",
    "On Brot's own house campaigns, the house share of all the entries, at the rate the campaign records, in place of a creator's share, when YES or NO wins and the pot splits.",
    "The Turbo fee, when Turbo is on: a part of the losing side's Turbo, at the campaign's recorded rate, when YES or NO wins and the pot splits. The winning side's Turbo is never charged.",
    "The opening fee: what a paid opening costs, less the part its tier puts in the pot as the prize.",
    "Brot's part of an added prize, when the pot splits, when it is refunded (one side only, a losing side too small to pay the fees, or nobody entered and it resolved YES or NO), or when the creator cancels a paid or credit campaign. A void, or the cancel of a house campaign, returns it to the sponsor with the prize.",
    "A one-sided fee on each entry in a refunded pot (one side only, or a losing side too small to pay the fees), except the first wallet's.",
    "The principal of an entry paid with a voucher, whenever that entry is refunded: it goes back to Brot's fee vault, never to the baker, so a voucher cannot be turned into SOL.",
    "Nothing else from the entries of a voided campaign. The opening fee follows the cause (below).",
  ],
  creatorTitle: "What the creator gets",
  creator: [
    "Its tier's share of all the entries (Loaf, Batch or Bakery), taken from the pot, when YES or NO wins and the losing side can pay it and Brot's fee.",
    "If the losing side is too small for both, the pot is refunded instead (below), and the creator gets nothing.",
    "Nothing in refunded pots or on voids, and never anything from the prize. A house campaign has no creator: its house share goes to Brot.",
  ],

  exampleTitle: "Worked example: YES wins",
  exampleIntro: (feeBps: number, shareBps: number) =>
    `An example, not a promise, at a fee of ${pct(feeBps)} and a creator's share of ${pct(shareBps)}: bakers put 6 SOL on YES and 4 SOL on NO, and YES wins.`,
  rows: {
    yes: "Entries on YES",
    no: "Entries on NO",
    fee: (feeBps: number) => `Brot's fee: ${pct(feeBps)} of the NO side`,
    creator: (shareBps: number, entered: string) => `Creator: ${pct(shareBps)} of the ${entered} SOL entered`,
    winners: "The YES side splits",
    perOne: "Each 1 SOL on YES gets back",
  },
  perOne: (ratio: string) => `${ratio} per 1`,
  withPrize: (prize: string, winners: string, ratio: string) =>
    `With a prize in the pot, the winners split it too. With a ${prize} SOL prize, the YES side splits ${winners} SOL: ${ratio} per 1.`,
  prizeSize:
    "A paid opening's prize is its tier's prize share of what it cost, so its size in SOL depends on the tier and on the SOL price when the campaign opened.",
  house: (houseShareBps: number, winners: string, ratio: string) =>
    `On a Brot house campaign there is no opening prize, and its house share, ${pct(houseShareBps)} of the entries in this example, goes to Brot instead of a creator: the YES side splits ${winners} SOL, ${ratio} per 1. A launch partner's credit campaign has no opening prize either unless the partner adds one, and its tier's creator share goes to the partner.`,
  exampleNote: "The NO side gets nothing back. Each payout is rounded down to the lamport, the smallest unit of SOL.",

  oneSidedTitle: "One side only",
  oneSidedIntro: (oneSidedBps: number) =>
    `Ana enters first with 1 SOL, then Bruno with 2 SOL and Carla with 3 SOL, all on YES. Nobody enters NO, so nobody lost, and every entry comes back, the first wallet's in full and the others less a one-sided fee, ${pct(oneSidedBps)} in this example.`,
  oneSidedRow: (back: string, fee: string | null) => `${back} SOL back · ${fee ? `${fee} SOL fee` : "no fee"}`,
  first: "first",
  oneSidedNote: (kept: string) =>
    `Brot keeps ${kept} SOL and, on a paid campaign, the opening fee. The prize goes back to whoever opened. The creator gets nothing.`,
  tooSmall:
    "The same refund applies, whichever side was right, when the losing side is too small to pay Brot's fee and the creator's share.",

  voidTitle: "Voided",
  voidText:
    "When a campaign cannot be decided, every entry comes back in full, with no fee, and the prize goes back to whoever opened it.",
  voidHouse:
    "The opening fee comes back too when the cause was Brot's: a reading Brot's service missed, or a void the team records as Brot's fault.",
  voidOutside:
    "Brot keeps the opening fee when the cause was outside Brot: an account that can no longer be read, a price feed that stopped updating, or a void the team records as an outside cause.",
  // [FD 2026-11-24: "ok para a versão nova da página de taxas"] In voidOutside's place while the config's Pyth-failure
  // switch (P-1, QUESTION-FORMATS-SPEC 1.0.2 section 7.10) is on: a Pyth failure on a price campaign opened then
  // returns everything (./void-outside-line.tsx).
  voidOutsidePythFailure:
    "Brot keeps the opening fee when the cause was outside Brot: an account that can no longer be read, or a void the team records as an outside cause. If a price feed stops updating in a price campaign opened while this rule is on, everything comes back, the opening fee included.",
  voidOutsidePythFailurePt:
    "A Brot fica com a taxa de abertura quando a causa foi externa: uma conta que não pode mais ser lida, ou uma anulação que a equipe registra como causa externa. Se um feed de preço parar de atualizar numa campanha de preço aberta com esta regra ligada, tudo volta, inclusive a taxa de abertura.",
  voidEmpty:
    "With no entry at all, the cause decides the same way: the opening fee comes back when the void was Brot's. Brot keeps it when the creator cancels, and when a campaign nobody entered resolves YES or NO.",

  openingTitle: "Opening a campaign",
  opening:
    "A wallet opens a campaign at one of the tiers, Loaf, Batch or Bakery, paying the tier's price, set in US$, in SOL at the Pyth SOL/USD price the transaction reads, less Pyth's confidence band; on devnet that is test SOL. The tier's prize share becomes the prize, in the pot on no side; the rest is Brot's opening fee, held in the campaign until it settles. The creation box shows each tier's price, prize share and creator share, as the program's config sets them.",
  openingMax:
    "The wallet signs a maximum in SOL, the quote plus 1%. If the price moves past it before the transaction lands, the opening fails: the opening payment is not taken, only the network fee.",
  openingRent:
    "Opening also needs a deposit for the campaign's two accounts (Solana's rent). It goes back to whoever opened when the campaign closes.",
  openingFree:
    "Brot's house campaigns open for free, with no creator: their house share goes to Brot. A launch partner may open with a Levain credit: nothing is charged, the prize is 0 unless the partner adds one, and the partner keeps its tier's creator share.",
  openingSite: "Any wallet can open a campaign from this site, under the rules above:",
  openingLink: "Open a campaign",

  refundTitle: "Refund policy",
  refunds: [
    "Voided: every entry back in full, with no fee. The prize back to whoever opened.",
    "One side only, or a losing side too small to pay the fees: every entry back, the first wallet's in full and the others less Brot's one-sided fee, whichever side was right. The prize back to whoever opened.",
    "On a price campaign that resolves YES, an entry made at or after the time of its YES proof comes back whole, with no fee.",
    "The opening fee comes back only when the cause of a void was Brot's, whether or not anyone entered.",
    "The part of an entry a voucher paid is never refunded to the baker: it goes back to Brot's fee vault.",
    "No early exit, and no refunds other than these. No instruction lets anyone, the team included, move or return an entry by hand.",
    "Payouts and refunds go to the wallet that entered, after the result is final: Brot's service sends them, and anyone can send them too. No time is promised.",
  ],

  costsTitle: "Rent and network fees",
  costs: [
    "Each entry opens a small account on Solana, and a wallet's first entry in a campaign opens one more. Their deposit (Solana's rent) comes back when the campaign settles, on either side.",
    "Every transaction pays Solana a network fee, about 0.000005 SOL per signature. You pay it when you join; whoever sends a payout pays it for that payout.",
    "No cap: a pot and an entry can be any size, from the campaign's minimum entry. A large entry lowers its own side's return.",
  ],
} as const;

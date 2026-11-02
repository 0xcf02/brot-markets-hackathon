/**
 * Purpose: the fee page's worked examples (BR-32), every number computed by the SDK's mirror of the program: the split
 *          of P1 §1.2 (6 SOL on YES and 4 SOL on NO, YES wins) through `snapshot`, the finalize math, with no prize, with
 *          a 4.5 SOL prize and as a house campaign (no prize; its house share, Brot's, taken as the program takes a
 *          creator share: the snapshot never cuts a share by who opened, `instructions/settlement/snapshot.rs`); and the
 *          one-sided pot of P1 §3.5 (1, 2 and 3 SOL, all on YES) through `oneSidedRefund`. P1's amounts are hundreds of
 *          a unit; here they are SOL, divided by 100, so every ratio is the same. Pure: no React.
 * Version: 0.2.0 (Sprint 36 lane s36f1: the house campaign's share, as the program takes it; 0.1.1, Sprint 34)
 * Sprint:  13 (site: ranking, notices and copy); 34; 36
 */
import { oneSidedRefund, snapshot, type Snapshot } from "@brot/sdk/read";

const SOL = 1_000_000_000n;
/**
 * The worked example's rates, and only the example's: the program's default fee and one-sided fee, the Loaf tier's
 * default creator share and the default house share (V5-PROGRAM-SPEC §5.1, §5.16; `houseShareBps` in
 * the devnet and mainnet init-params files). The fee page is drawn at build time and reads no config, so the page states these as
 * the example's (copy.ts takes them as arguments); a campaign's own rates are on its page.
 */
export const RATES = { feeBps: 1_000, oneSidedFeeBps: 100, creatorShareBps: 100, houseShareBps: 100 } as const;
export const EXAMPLE = { yes: 6n * SOL, no: 4n * SOL, prize: (45n * SOL) / 10n } as const;

export type SplitExample = {
  prize: bigint;
  fee: bigint;
  creator: bigint;
  winners: bigint;
  /** What each 1 SOL on the winning side gets back, in thousandths, rounded down: 1583 is 1.583. */
  perOneMilli: bigint;
};

function split(prize: bigint, shareBps: number): SplitExample {
  const s: Snapshot = snapshot({
    verdict: { kind: "Yes" },
    yesTotal: EXAMPLE.yes,
    noTotal: EXAMPLE.no,
    lateYes: 0n,
    lateNo: 0n,
    prize,
    openingFee: 0n,
    feeBps: RATES.feeBps,
    oneSidedFeeBps: RATES.oneSidedFeeBps,
    creatorShareBps: shareBps,
    // As the program's snapshot: no share is cut by who opened; a house campaign's share is Brot's at collect_fee.
    creatorIsTeam: false,
  });
  return {
    prize,
    fee: s.feeTotal,
    creator: s.creatorShare,
    winners: s.distributable,
    perOneMilli: (s.distributable * 1_000n) / s.winningTotal,
  };
}

/**
 * YES wins: without a prize, with the 4.5 SOL prize, and on a house campaign (no prize; `creator` is then the house
 * share, which goes to Brot, not to a creator).
 */
export const splitExamples = () => ({
  noPrize: split(0n, RATES.creatorShareBps),
  withPrize: split(EXAMPLE.prize, RATES.creatorShareBps),
  house: split(0n, RATES.houseShareBps),
});

/** Ana enters first with 1 SOL, Bruno with 2 and Carla with 3, all on YES; nobody enters NO. */
export const oneSidedExample = () =>
  [
    { name: "Ana", amount: 1n * SOL, first: true },
    { name: "Bruno", amount: 2n * SOL, first: false },
    { name: "Carla", amount: 3n * SOL, first: false },
  ].map((b) => ({ ...b, ...oneSidedRefund(b.amount, RATES.oneSidedFeeBps, b.first) }));

/** Thousandths as a ratio: 1583n → "1.583", 1600n → "1.6". */
export const perOne = (milli: bigint): string =>
  `${milli / 1_000n}.${(milli % 1_000n).toString().padStart(3, "0")}`.replace(/\.?0+$/, "");

/** Lamports as SOL with the trailing zeros dropped: 9_500_000_000n → "9.5". */
export const solText = (lamports: bigint): string => {
  const whole = lamports / SOL;
  const frac = (lamports % SOL).toString().padStart(9, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : `${whole}`;
};

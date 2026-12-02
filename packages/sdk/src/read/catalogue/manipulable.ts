/**
 * Purpose: the manipulable sentence by rule (QUESTION-FORMATS-SPEC 1.0.2 sections 3.2 and 14; FD 2026-11-17, Q-20a and
 *          F-09 option 2): each kind whose source section 3.2 marks "Yes" (moved cheaply), with who can move its number,
 *          and the sentence a page shows for it, chosen by that source. A Pyth price (kinds 0 and 8) and the Clock
 *          (kind 9: "does not move") are not moved cheaply, and kind 6 is retired: they carry none.
 * Version: 0.3.0 (Sprint 55: kinds 11 to 15, 17 and 18 as proposals; 0.2.0, Sprint 46: K1, K2, K5 and K7 confirmed, FD 2026-11-24; kind 10, a validator's share, by section 14)
 * Sprint:  44 (lane qw); 46
 *
 * The specification names the sentence for a stake pool's size and a validator's stake ("Anyone with money": a
 * deposit, a delegation; questions 21, 22, 23, 52 and 75), so kinds 3, 4 and 10 carry it as section 14 words it. For
 * K1 (burning), K2 (locking LP), K5 (buying out the curve) and K7 (trading in the pool) it left the choice to the
 * catalogue; the founder chose the same sentence for all four [FD 2026-11-24: the recommendation for the K sentences,
 * "all A", in translation], since in each anyone who spends money can move the number.
 */
import { ReaderKind } from "../../idl/generated/types";
import { MANIPULABLE, type Mover, type Words } from "./words";

export type ManipulableKind = {
  mover: Mover;
  /** The founders gave this kind's sentence (section 14); `false`: a proposal, shown nowhere yet. */
  confirmed: boolean;
  /** How the number moves, as section 3.2's last column says it. */
  how: string;
};

export const MANIPULABLE_KINDS: Readonly<Partial<Record<ReaderKind, ManipulableKind>>> = {
  [ReaderKind.StakePoolTvlAtLeast]: { mover: "anyone-with-money", confirmed: true, how: "a deposit moves it" },
  [ReaderKind.StakeAtLeast]: { mover: "anyone-with-money", confirmed: true, how: "delegations move it" },
  // [FD 2026-11-24] The mint authority is revoked at opening, so the supply only falls by burning, and any holder can
  // burn its own tokens.
  [ReaderKind.SupplyAtMost]: { mover: "anyone-with-money", confirmed: true, how: "burning" },
  // [FD 2026-11-24] Anyone can add liquidity to the DAMM v2 pool and lock it permanently.
  [ReaderKind.DammV2LockedAtLeast]: { mover: "anyone-with-money", confirmed: true, how: "locking LP" },
  // [FD 2026-11-24] Anyone who buys the rest of the curve completes it.
  [ReaderKind.DbcGraduated]: { mover: "anyone-with-money", confirmed: true, how: "buying out the curve" },
  // [FD 2026-11-24] Anyone trading in the pool moves its price.
  [ReaderKind.PoolPriceAverage]: { mover: "anyone-with-money", confirmed: true, how: "trading in the pool" },
  // Sprint 46: a validator's share of the stake, which delegations move (section 3.2 names question 52; section 14's
  // sentence for "a delegation").
  [ReaderKind.StakeShareAtLeast]: { mover: "anyone-with-money", confirmed: true, how: "delegations move it" },
  // Sprint 55, the Sprint 54 train's D3 (option 1) [PROP, `confirmed` false: shown nowhere until Ronaldo says so]. Kinds 11, 12, 13, 14 and 15
  // are moved by anyone who spends money, on the same grounds as K2, K5 and K7: trading in the pool pays its fees (11, 13), adding liquidity
  // to the older AMM and locking it (12), and buying the rest of a curve fills it (14, 15). Kinds 17 and 18 (a Kamino vault's performance
  // fees, the hub's burned tokens) are moved only by whoever operates the account, so they carry the operator's sentence; Ronaldo chooses
  // both. Kind 16 (a balance that falls) is closed and carries none.
  [ReaderKind.DammV2FeesAtLeast]: { mover: "anyone-with-money", confirmed: false, how: "trading in the pool" },
  [ReaderKind.AmmLockedLpAtLeast]: { mover: "anyone-with-money", confirmed: false, how: "locking LP" },
  [ReaderKind.ClmmFeesAtLeast]: { mover: "anyone-with-money", confirmed: false, how: "trading in the pool" },
  [ReaderKind.DbcGraduatedWithin]: { mover: "anyone-with-money", confirmed: false, how: "buying out the curve" },
  [ReaderKind.PepperGraduated]: { mover: "anyone-with-money", confirmed: false, how: "buying out the curve" },
  [ReaderKind.KaminoVaultFeesAtLeast]: { mover: "operator", confirmed: false, how: "whoever operates the vault" },
  [ReaderKind.HubBurnedAtLeast]: { mover: "operator", confirmed: false, how: "whoever runs the buyback" },
};

/** Whether section 3.2 marks the kind's source "Yes" (moved cheaply), confirmed sentence or not. */
export const kindIsManipulable = (kind: ReaderKind): boolean => MANIPULABLE_KINDS[kind] !== undefined;

/** The sentence a page of a campaign of `kind` shows, in both languages; `null` when none is due or confirmed yet. */
export function manipulableSentence(kind: ReaderKind): Words | null {
  const rule = MANIPULABLE_KINDS[kind];
  return rule?.confirmed ? MANIPULABLE[rule.mover] : null;
}

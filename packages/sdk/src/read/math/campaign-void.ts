/**
 * Purpose: P-1's byte and the class of a stored void read with the campaign that holds it (QUESTION-FORMATS-SPEC 1.0.2
 *          section 7.10, "Where the byte is read"). Mirrors programs/brot-markets/src/state/campaign/question_reserve.rs
 *          (`price_failure_house`: the first byte of `Campaign`'s 259-byte reserve, offset 765, read as on only at 1)
 *          and state/campaign/void_class.rs (`is_pyth_failure`, `campaign_void_class`): on a campaign whose opening
 *          copied P-1's switch at 1, a Pyth failure is a house failure, `StaleFeed` on kinds 0 and 8 and
 *          `UnreadableAccount` on kind 0, so Brot's opening fee goes back; any other reason, and a campaign holding 0,
 *          keeps `VoidClass::of` (./void.ts).
 * Version: 0.4.0 (Sprint 57: a read mode for the services, A4; 0.3.0, the Sprint 54 train's fix round: a house Cake's `UnreadableAccount`, D54-13; 0.2.0, Sprint 47: kind 19's arm and `relabelRefused`; 0.1.0, Sprint 45)
 * Sprint:  45 (lane qw: P-1 in the SDK [FD 2026-10-26; FD 2026-11-17, page 4 option 2]); 47; 57 (lane qs)
 *
 * Per cluster, as the program's `cfg` lines build it (../clusters.ts, `readsPriceFailureByte`): the devnet build
 * compiles both files under `question-formats`; the mainnet build compiles neither, so it classes by the reason alone
 * and never reads the byte. No mainnet-build instruction writes offset 765 (the reserve is zeroed at creation and only
 * P-1's copy writes it), so a caller that names no cluster reads it as the devnet build does, which is the mainnet
 * build's answer there too. tests/sdk/contract-p1.test.ts holds each line to the program's source.
 */
import type { Campaign } from "../../idl/generated/accounts";
import { Origin, ReaderKind, VoidReason } from "../../idl/generated/types";
import type { Cluster } from "../clusters";
import { appliesPriceFailureByte, type ReadMode } from "../clusters-read";
import { voidClassOf, type VoidClass } from "./void";

/** Where P-1's byte lies in the 1,024-byte account: the first byte of the reserve (`PRICE_FAILURE_HOUSE_OFFSET`). */
export const PRICE_FAILURE_HOUSE_OFFSET = 765;

/** What the class reads of a campaign: its kind, its stored reason and its reserve. */
export type VoidClassInput = Pick<Campaign, "kind" | "voidReason" | "reserved" | "origin">;

/** P-1: a Pyth failure is a house failure on this campaign (its opening copied the switch at 1), where the build reads it. */
export const priceFailureHouse = (
  c: Pick<Campaign, "reserved">,
  cluster: Cluster = "devnet",
  mode: ReadMode = "offer",
): boolean => appliesPriceFailureByte(cluster, mode) && c.reserved[0] === 1;

/**
 * Whether `reason` is Pyth's failure on a campaign of `kind` (`is_pyth_failure`): Pyth's sponsored account stale at the
 * deadline (`StaleFeed`, kinds 0 and 8), and on kind 0 that account unreadable or carrying another exponent
 * (`UnreadableAccount`); kind 8 records no `UnreadableAccount`.
 */
export function isPythFailure(kind: number, reason: VoidReason): boolean {
  if (kind === ReaderKind.PriceTouch) return reason === VoidReason.StaleFeed || reason === VoidReason.UnreadableAccount;
  if (kind === ReaderKind.PriceAtClose) return reason === VoidReason.StaleFeed;
  // Sprint 47: kind 19, whose campaigns all hold 1: a stale price record and a changed exponent.
  if (kind === ReaderKind.CakeAnswer) return reason === VoidReason.StaleFeed || reason === VoidReason.ExponentChanged;
  return false;
}

/**
 * `is_house_cake_unreadable` (D54-13 [FD 2026-12-02]): kind 19 opened by the house, whose `UnreadableAccount` (a counter that fell, a
 * subject's account, an overflow) is a house failure: a sealed entry's fee returns, as it does on a silence. It sits in `void_class.rs`, which the
 * mainnet build does not compile, so it applies where P-1's byte is read; it needs no byte itself. No other kind, origin or reason changes class.
 */
export const isHouseCakeUnreadable = (c: Pick<Campaign, "kind" | "origin">, reason: VoidReason): boolean =>
  c.kind === ReaderKind.CakeAnswer && c.origin === Origin.House && reason === VoidReason.UnreadableAccount;

/**
 * `relabel_allowed` (state/campaign/void_class.rs, Sprint 47's fix round [ORCH 2026-11-24, decision 13]): on a campaign
 * holding P-1's byte at 1, a team key's void in review or the admin's at stage 2 may not record `TeamOutsideCause`
 * over a stored void classed as a house failure (`HouseFailureRelabel`); a stored YES or NO, or byte 0, passes.
 */
export const relabelRefused = (c: VoidClassInput, reason: VoidReason, cluster: Cluster = "devnet"): boolean =>
  priceFailureHouse(c, cluster) &&
  campaignVoidClass(c, cluster) === "HouseFailure" &&
  reason === VoidReason.TeamOutsideCause;

/**
 * The class of the campaign's stored void reason (`campaign_void_class`); `null` for `None`, which is not a void. A
 * campaign holding 1 turns a Pyth failure into a house failure (P-1); any other reason, or a campaign holding 0, is
 * `voidClassOf`'s, which throws on a reason no variant names, as the program's `try_from` refuses it. A SERVICE passes
 * `mode` `"read"` (Sprint 57, A4): it reads the byte whatever build the cluster runs now, so an upgrade of the program
 * finds it already reading; the site and the summary keep the default, the build's own list.
 */
export function campaignVoidClass(
  c: VoidClassInput,
  cluster: Cluster = "devnet",
  mode: ReadMode = "offer",
): VoidClass | null {
  if (priceFailureHouse(c, cluster, mode) && isPythFailure(c.kind, c.voidReason)) return "HouseFailure";
  if (appliesPriceFailureByte(cluster, mode) && isHouseCakeUnreadable(c, c.voidReason)) return "HouseFailure";
  return voidClassOf(c.voidReason);
}

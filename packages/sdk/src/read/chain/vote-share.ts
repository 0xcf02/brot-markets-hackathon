/**
 * Purpose: VS, a vote account's share of the cluster's stake (QUESTION-FORMATS-SPEC 1.0.2 sections 3.1 and 3.2), as kind
 *          10 (`StakeShareAtLeast`) compares it: whether the share reaches a target in bps, by cross-multiplication,
 *          and the share in bps rounded down or up; a cluster with no stake reaches nothing and has a share of zero.
 *          Mirrors programs/brot-markets/src/readers/values/vote_stake.rs (`Share::reaches`, `Share::bps`).
 * Version: 0.1.0
 * Sprint:  46 (lane qw)
 *
 * The program reads both stakes by syscall (`sol_get_epoch_stake` of the vote account, and of a null address for the
 * cluster's total), never from account bytes: a client passes them, read from its RPC (`getVoteAccounts`' activated
 * stake of the vote account, and of every vote account for the total), or the check refuses less than the program
 * does. LiteSVM and Surfpool answer zero to both reads.
 */
import { i128 } from "../math/integers";

const BPS = 10_000n;

/** A vote account's stake and the cluster's, read together in one epoch (lamports). */
export type StakeShare = { stake: bigint; total: bigint };

/** `Share::reaches`: `stake × 10,000 ≥ target × total`; a cluster with no stake reaches nothing. */
export function shareReaches(share: StakeShare, targetBps: bigint): boolean {
  if (share.total === 0n) return false;
  return i128(share.stake * BPS) >= i128(targetBps * share.total);
}

/** `Share::bps`: the share in bps, rounded down (`up` false) or up; zero for a cluster with no stake. */
export function shareBps(share: StakeShare, up: boolean): bigint {
  if (share.total === 0n) return 0n;
  const held = i128(share.stake * BPS);
  return i128(held + (up ? share.total - 1n : 0n)) / share.total;
}

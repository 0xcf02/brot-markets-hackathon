/**
 * Purpose: a statement engine's output in the shape the payout pipeline reads (Sprint 31's `EarnedFile`,
 *          payouts/earned.ts; Sprint 32): each wallet with everything it has earned in one program so far, in lamports
 *          and, for the BD program's fixed pay, in USDC base units, with what each lamport is made of (`components`),
 *          sorted by wallet; and the statement's id, a short token naming the program, the indexer's slot and a digest
 *          of the lines and the rules (`<program>-s<slot>-<12 hex>`), so the same inputs always give the same id and
 *          any change gives another. Every amount is an exact integer; nothing is capped or netted across programs (the
 *          40% cap is a documented rule only). It carries the genesis hash of the indexer's cluster (the second review:
 *          `prepare` refuses another cluster's statement). Checked against the pipeline's own schema before it is
 *          returned.
 * Version: 0.1.0 (the second review: the cluster's genesis hash)
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 */
import { createHash } from "node:crypto";

import { EarnedFileSchema, type EarnedFile } from "../payouts/earned";
import type { ProgramName } from "../payouts/programs";
import { canonical } from "../records";
import type { AsOf } from "./facts";

type Sum = { earned: bigint; usdc: bigint; components: Map<string, bigint> };

/** Per-wallet sums of one program's statement. */
export class Sums {
  private readonly of = new Map<string, Sum>();

  private at(wallet: string): Sum {
    return this.of.get(wallet) ?? this.of.set(wallet, { earned: 0n, usdc: 0n, components: new Map() }).get(wallet)!;
  }

  /** Lamports `wallet` earned as `part` (a component's name). */
  add(wallet: string, part: string, lamports: bigint): void {
    if (lamports <= 0n) return;
    const s = this.at(wallet);
    s.earned += lamports;
    s.components.set(part, (s.components.get(part) ?? 0n) + lamports);
  }

  /** USDC base units `wallet` earned (the BD's fixed pay; the sponsor's BD on a USDC prize, 2026-11-11). */
  addUsdc(wallet: string, units: bigint): void {
    if (units > 0n) this.at(wallet).usdc += units;
  }

  /** The lines, sorted by wallet, with every component that earned something. */
  lines(): { wallet: string; earned: string; earned_usdc?: string; components?: Record<string, string> }[] {
    return [...this.of]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([wallet, s]) => ({
        wallet,
        earned: s.earned.toString(),
        ...(s.usdc > 0n ? { earned_usdc: s.usdc.toString() } : {}),
        ...(s.components.size > 0
          ? { components: Object.fromEntries([...s.components].map(([k, v]) => [k, v.toString()])) }
          : {}),
      }));
  }

  get size(): number {
    return this.of.size;
  }
}

/** The program's statement as of `asOf`, its id derived from what it says and the rules it was computed under. */
export function earnedFileOf(program: ProgramName, asOf: AsOf, sums: Sums, rules: string): EarnedFile {
  const lines = sums.lines();
  const digest = createHash("sha256")
    .update(canonical({ program, genesis: asOf.genesis, as_of_slot: asOf.slot.toString(), lines, rules }))
    .digest("hex")
    .slice(0, 12);
  return EarnedFileSchema.parse({
    program,
    statement: `${program}-s${asOf.slot}-${digest}`,
    genesis: asOf.genesis,
    as_of_slot: asOf.slot.toString(),
    lines,
  });
}

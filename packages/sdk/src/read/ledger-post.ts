/**
 * Purpose: the arguments of `ledger_post` from what the count wrote (QUESTION-FORMATS-SPEC 1.0.8 sections 4.4 and 8.3; Sprint 55): `summary.json` of
 *          services/ledger-count (its `total`, `program_totals`, `crossing`, `rows_sha256`) and the crossing block's time (`crossing-time`, from the
 *          side file `block-times.jsonl`, outside every hash) become the 129 bytes the program reads, the totals in THE CAKE'S SUBJECT ORDER (never A
 *          and B: a duel's group 0 subject first). Pure: it reads no file and calls no node. A post is made only from a summary whose whole-range
 *          `verify --rpc` passed on a second provider; this function cannot know that, so the poster's own procedure says it.
 * Version: 0.1.0
 * Sprint:  55 (lane qw, Part B)
 *
 * What it refuses (a `RangeError`, before any transaction): a summary of another rule, range, program, line or hash than the Cake's (the line decides
 * the crossing, which decides which joins are returned whole, and the program cannot see it: rules 0 and 3 need the Cake's own line, rules 1 and 2 none,
 * a crossing's running total at or above it); a count whose burn check found a block that differs; a count of another cluster than the caller names; a
 * program the Cake names that the summary has no total for; a crossing with no block time (a post needs a positive time inside the question's interval, which the program
 * checks again). It never invents a number: the totals are the summary's, as strings of whole numbers.
 */
import type { Cake } from "../idl/generated/accounts";
import { hexToBytes, bytesToHex } from "./bytes";
import { usedSubjects } from "./cake";
import type { Cluster } from "./clusters";
import { GENESIS_HASHES, LEDGER_RULE, LEDGER_RULE_NAMES, ledgerNamesProgram } from "./ledger";
import type { LedgerPostArgs } from "./validate/ledger-post";

/** The fields of `summary.json` a post reads (services/ledger-count/src/output.ts `Summary`). */
export type LedgerCountSummary = {
  rule: string;
  rule_hash: string;
  /** The cluster the count read (services/ledger-count `Head`); optional only for a summary written before the field was read here. */
  genesis_hash?: string;
  from_slot: number;
  to_slot: number;
  /** The line the count crossed against: the Cake's on rules 0 and 3, `null` on rules 1 and 2 (`Head.line`). */
  line: string | null;
  total: string;
  program_totals: { program: string; total: string }[] | null;
  crossing: { slot: number; running: string } | null;
  rows_sha256: string;
  /** Blocks whose own money is not 2,500 lamports per fee signature (`BurnCheck`); `differing` above zero means a count run with `--allow-burn-mismatch`. */
  burn_check?: { blocks: number; differing: number; first_differing_slot: number | null } | null;
};

const whole = (text: string, what: string): bigint => {
  if (!/^-?\d+$/.test(text)) throw new RangeError(`${what} is not a whole number: ${text}`);
  return BigInt(text);
};

/**
 * The post for `cake` from `summary` and the crossing block's `crossingTime` (Unix seconds, `null` when the side file had none or the summary
 * names no crossing). The Cake's `from_slot` and `to_slot` are the question's own (its creation and its Clock record): the summary must say the same.
 */
export function ledgerPostArgsOf(
  cake: Pick<Cake, "subjects" | "subjectCount" | "content" | "createdSlot" | "records">,
  summary: LedgerCountSummary,
  crossingTime: bigint | null,
  cluster?: Cluster,
): LedgerPostArgs {
  const used = usedSubjects(cake);
  const slot = used[0]?.field ?? 0;
  if (summary.rule !== LEDGER_RULE_NAMES[slot])
    throw new RangeError(`the summary counts ${summary.rule}, not the Cake's rule`);
  if (summary.rule_hash !== bytesToHex(cake.content.ruleHash))
    throw new RangeError("the summary's rule hash is not the Cake's");
  if (cluster !== undefined && summary.genesis_hash !== GENESIS_HASHES[cluster])
    throw new RangeError(
      `the summary was counted on another cluster than ${cluster} (its genesis hash is not ${cluster}'s)`,
    );
  if ((summary.burn_check?.differing ?? 0) > 0)
    throw new RangeError(
      "the count's burn check found blocks whose own money differs: it was run with --allow-burn-mismatch",
    );
  const line = ledgerNamesProgram(slot) ? null : cake.content.line.toString();
  if (summary.line !== line)
    throw new RangeError(
      `the summary's line is ${summary.line ?? "none"}, the Cake's is ${line ?? "none"}: the crossing would be another`,
    );
  if (
    summary.crossing !== null &&
    line !== null &&
    whole(summary.crossing.running, "the crossing's running total") < BigInt(line)
  )
    throw new RangeError("the crossing's running total is below the Cake's line: it is not a crossing of this Cake");
  const to = cake.records[0]?.measureSlot ?? 0n;
  if (BigInt(summary.from_slot) !== cake.createdSlot || BigInt(summary.to_slot) !== to)
    throw new RangeError("the summary's range is not the Cake's own (its creating slot to its Clock record's)");
  const totals: [bigint, bigint] = [0n, 0n];
  used.forEach((s, i) => {
    if (!ledgerNamesProgram(slot)) return void (totals[i] = whole(summary.total, "the total"));
    const found = summary.program_totals?.find((p) => p.program === s.account);
    if (found === undefined)
      throw new RangeError(`the summary has no total for the program ${s.account} the Cake names`);
    totals[i] = whole(found.total, `${s.account}'s total`);
  });
  const crossed = summary.crossing !== null;
  if (crossed && (slot === LEDGER_RULE.byProgram || slot === LEDGER_RULE.lead))
    throw new RangeError("a by-program rule has no crossing: the summary is not this Cake's");
  if (crossed && (crossingTime === null || crossingTime <= 0n))
    throw new RangeError("the crossing block has no time in the side file: the program needs a positive one");
  return {
    ruleHash: hexToBytes(summary.rule_hash),
    fromSlot: BigInt(summary.from_slot),
    toSlot: BigInt(summary.to_slot),
    totals,
    crossed,
    crossingSlot: summary.crossing === null ? 0n : BigInt(summary.crossing.slot),
    crossingTime: crossed ? crossingTime! : 0n,
    dataHash: hexToBytes(summary.rows_sha256),
  };
}

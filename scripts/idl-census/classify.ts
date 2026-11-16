// Purpose: flag the account fields that could become a Brot reader, by name and type only: an integer whose name says
//          it accumulates something of value (strong), an integer of value that may be a running balance (weak), and
//          a one-way milestone (flag: completed, graduated, migrated, finished). A name is a lead, not a fact: each
//          lead still goes through the reader checklist (does it only grow, who can move it, at what cost).
// Version: 0.0.1
// Sprint:  none (research, 2026-11-14: the founder's IDL census)

import type { Field, Shape } from "./shape";

export type Strength = "strong" | "weak" | "flag";
export type Candidate = Field & { account: string; family: string; strength: Strength };

/** What the field measures, tested on its whole path (so "metrics.total_protocol_a_fee" counts as fees). */
const FAMILIES: [string, RegExp][] = [
  ["fees", /fee|revenue|tip|commission|royalt|spread_earned/],
  ["volume", /volume|swap|traded|turnover|notional/],
  ["supply", /burn|minted|supply|issued/],
  ["flows", /deposit|withdr|stake|staking|borrow|repa(id|y)|lent|lend|liquidat|bridged|lock/],
  ["rewards", /reward|claim|earn|distribut|harvest|emission|yield|payout|interest/],
  ["counts", /count|^num_|_num$|number_of|trades$|holders|users|positions/],
];
const MILESTONE = /complete|graduat|migrat|finish|settled|resolved|finaliz|ended_at|end_ts|sunset/;
/** It accumulates: the code more likely only adds to it. */
const CUMULATIVE = /total|cumulative|accum|lifetime|growth|all_time|_ever|acc_|_acc$|sum_/;
/** Settings, limits and bookkeeping that share words with the families, tested on each path segment, so a field
 *  under `config.` or `ticks[].` is dropped too. A mint's total supply is set once, and a volatility accumulator
 *  decays: neither accumulates value. */
const NOISE =
  /bps|basis_point|rate|ratio|percent|pct|numerator|denominator|^max_|^min_|_max$|_min$|limit|threshold|decimal|bump|padding|reserved|_pad|discriminator|version|seed|_index$|_idx|config|authority|_cap$|^cap_|target|param|multiplier|factor|period|duration|delay|interval|window|schedule|tier|_bump|nonce|offset|_len$|_size$|slippage|price|sqrt|tick|weight|scale|precision|exponent|fee_owner|_mint$|vault|bitmap|^last_|_last$|_last_|updated|_at_slot$|option|_mode$|_type$|_kind$|inside|checkpoint|snapshot|debt|volatility|total_supply/;
const INTEGER = /^(u|i)(8|16|32|64|128)$|^\[(u|i)(32|64|128); \d+\]$/;
const BOOLISH = /^(bool|u8)$/;
const TIMESTAMP = /^(i|u)64$/;

export function classifyField(account: string, field: Field): Candidate | null {
  const path = field.path;
  if (path.split(".").some((segment) => NOISE.test(segment.replace("[]", "")))) return null;
  if (MILESTONE.test(path) && (BOOLISH.test(field.type) || TIMESTAMP.test(field.type))) {
    return { ...field, account, family: "milestones", strength: "flag" };
  }
  if (!INTEGER.test(field.type)) return null;
  const family = FAMILIES.find(([, pattern]) => pattern.test(path))?.[0];
  if (!family) return null;
  return { ...field, account, family, strength: CUMULATIVE.test(path) ? "strong" : "weak" };
}

export function classify(shape: Shape): Candidate[] {
  const out: Candidate[] = [];
  for (const account of shape.accounts) {
    for (const field of account.fields) {
      const candidate = classifyField(account.name, field);
      if (candidate) out.push(candidate);
    }
  }
  return out;
}

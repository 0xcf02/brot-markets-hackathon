/**
 * Purpose: a Cake of one of Sprint 51's four formats for the site's tests (a race, when, how many, a ranking): `cakeOf`'s Cake with its
 *          content and the subjects' marks set as the program stores them, so a test names only what it changes.
 * Version: 0.1.0
 * Sprint:  51 (lane qw)
 */
import * as R from "@brot/sdk/read";

import { cakeOf, DEADLINE, OPENS } from "./pot-fixtures";

/** A Cake of one of the four formats over `symbols`, its content and marks set as the program stores them. */
export function cakeOfNew(o: {
  format: R.Format;
  symbols?: string[];
  answers: number;
  field?: number;
  directions?: number[];
  targets?: bigint[];
  bounds?: bigint[];
  threshold?: bigint;
  orderDesc?: boolean;
  epochStart?: bigint;
  clock?: boolean;
  state?: R.CakeState;
  bookClosesAt?: bigint;
}): R.Cake {
  const base = cakeOf({ format: o.format, symbols: o.symbols, answers: o.answers, state: o.state });
  const pad = (v: bigint[], n: number) => [...v, ...Array<bigint>(n).fill(0n)].slice(0, n);
  return {
    ...base,
    bookClosesAt: o.bookClosesAt ?? 0n,
    content: {
      ...base.content,
      deadlineAt: DEADLINE,
      opensAt: OPENS,
      orderDesc: o.orderDesc ?? false,
      targets: pad(o.targets ?? [], 4),
      bounds: pad(o.bounds ?? [], 7),
      threshold: o.threshold ?? 0n,
      epochStart: o.epochStart ?? 0n,
    },
    subjects: base.subjects.map((s, i) => ({
      ...s,
      ...(o.clock ? { source: R.SubjectSource.Clock } : {}),
      field: o.field ?? 0,
      direction: o.directions?.[i] ?? 0,
    })),
    records: base.records.map((r) => ({ ...r, exponent: -8 })),
  };
}

/**
 * Purpose: the pot vectors' `pot` rows for the LiteSVM replay (QUESTION-FORMATS-SPEC 1.0.5 section 15): a row's inputs and
 *          expected outputs parsed, and the plateau curve written here from the specification, apart from the program's.
 * Version: 0.1.0
 * Sprint:  50 (the pot's tally, snapshot, payments and close)
 */
export type Join = {
  wallet: number;
  answer: number;
  t: bigint;
  amount: bigint;
  turbo: bigint;
  voucher: boolean;
  late: boolean;
};

/** The plateau curve in basis points, written here from the specification and not from the program. */
export function weightAt(period: bigint, t: bigint): bigint {
  const knee = period / 2n;
  if (t <= knee) return 10_000n;
  const w = 500n + (9_500n * (period - t)) / (period - knee);
  return w < 1n ? 1n : w;
}
export const weighted = (amount: bigint, w: bigint) =>
  amount === 0n ? 0n : (amount * w) / 10_000n < 1n ? 1n : (amount * w) / 10_000n;

export function parse(line: string) {
  const [, inputs, outputs] = line.split(",") as [string, string, string];
  const f = inputs.split(";");
  const joins: Join[] = (f[13] ?? "")
    .split("|")
    .filter(Boolean)
    .map((j) => {
      const [wallet, answer, t, amount, turbo, voucher, late] = j.split(":") as string[];
      return {
        wallet: Number(wallet),
        answer: Number(answer),
        t: BigInt(t!),
        amount: BigInt(amount!),
        turbo: BigInt(turbo!),
        voucher: voucher === "1",
        late: late === "1",
      };
    });
  const o = outputs.split(";");
  const entries = (o[14] ?? "")
    .split("|")
    .filter(Boolean)
    .map((e) => e.split(":").map((x, i) => (i < 2 ? Number(x) : BigInt(x))) as [number, number, ...bigint[]]);
  return {
    name: f[0]!,
    answers: Number(f[1]),
    period: BigInt(f[2]!),
    verdict: f[3]!,
    big: f.slice(4, 13).map((x) => BigInt(x)) as bigint[],
    joins,
    mode: o[0]!,
    snap: o.slice(1, 14).map((x) => BigInt(x)),
    entries,
  };
}

export const modes = ["Split", "OneSided", "NobodyRight", "Refund"];

/** A row whose money no account can hold (the host rows that probe u64's edge) is for the host tests. */
export const FITS = (1n << 62n) - 1n;

/**
 * Purpose: what the signed-bytes summary says for `admin_set_formats` (instruction 78, QUESTION-FORMATS-SPEC 1.0.2
 *          section 12): every field of the formats section the admin signs, in words, each with its code bound
 *          (`FormatsSection::validate`, state/config/formats/bounds.rs) and "the program refuses it" when outside, read
 *          from the very bytes (a flag byte that is neither 0 nor 1, a reserve byte that is not zero), so the admin
 *          sees the whole section the call replaces and what each part decides.
 * Version: 0.1.0
 * Sprint:  44 (lane qw)
 */
import { Format, ReaderKind, SubjectSource, type FormatsSection } from "../idl/generated/types";
import { formatBps } from "../read/format";
import { FORMATS_BOUNDS as B } from "../read/questions-constants";

const REFUSED = " (outside its bound: the program refuses it, LimitOutOfRange)";
/** The section's offsets in the instruction's data, the discriminator first (161 bytes in all). */
const AT = { set: 1, priceFailureHouse: 146, reserve: 147, end: 161 } as const;

const within = (value: number | bigint, min: number | bigint, max: number | bigint) =>
  value >= min && value <= max ? "" : REFUSED;

/** The names of a bitmask's bits, by an enum's names; a bit outside `known` is named by number and refused. */
function bitsText(mask: number, names: Record<number, string>, known: number): string {
  const out: string[] = [];
  for (let bit = 0; bit < 32; bit++) {
    if (!((mask >>> bit) & 1)) continue;
    const name = names[bit];
    out.push(((known >>> bit) & 1) === 1 && name ? name : `bit ${bit}${REFUSED}`);
  }
  return out.join(", ") || "none";
}

/** `ReaderKind`'s names by byte; `public_kinds` may hold kinds 9 to 19 only. */
const KIND_NAMES = ReaderKind as unknown as Record<number, string>;

/** The formats section in words, from its decoded fields and the instruction's own bytes. */
export function formatsText(s: FormatsSection, data: Uint8Array): string {
  const flag = (at: number) => data[at];
  const set = flag(AT.set) === 1 ? "set" : `not set${REFUSED}`;
  const pyth = flag(AT.priceFailureHouse);
  const failure =
    pyth === 0
      ? "off: a Pyth failure in a price campaign stays an outside cause, as today"
      : pyth === 1
        ? "on: in a price campaign (kinds 0 and 8) opened from now on, a Pyth failure is Brot's, and everything comes back, the opening fee included"
        : `byte ${pyth}${REFUSED}`;
  const reserve = data.slice(AT.reserve, AT.end).every((byte) => byte === 0)
    ? ""
    : `; its reserve is not zero${REFUSED}`;
  const floors = s.subjectFloorsUsd
    .map((usd, i) => `${SubjectSource[i] ?? `source ${i}`} ${usd === 0n ? "refused (no floor set)" : `US$${usd}`}`)
    .map((text, i) => text + (s.subjectFloorsUsd[i] > BigInt(B.subjectFloorUsdMax) ? REFUSED : ""));
  return [
    `the section ${set}`,
    `formats on: ${bitsText(s.formatsEnabled, Format as unknown as Record<number, string>, B.knownFormatBits)}`,
    `kinds any wallet may open: ${bitsText(s.publicKinds, KIND_NAMES, B.publicKindBits)} (the rest through the house paths only)`,
    `sources any wallet may read: ${bitsText(s.publicSources, SubjectSource as unknown as Record<number, string>, B.knownSourceBits)}`,
    `Brot's fee in a pot at most ${formatBps(s.feeCapBps)} of the entries when someone is right${within(s.feeCapBps, B.feeCapBps.min, B.feeCapBps.max)}`,
    `price and stamp records within ${s.priceGraceSecs} s${within(s.priceGraceSecs, B.priceGraceSecs.min, B.priceGraceSecs.max)}`,
    `counter and Clock records within ${s.counterGraceSecs} s${within(s.counterGraceSecs, B.counterGraceSecs.min, B.counterGraceSecs.max)}`,
    `a Cake's entry period at least ${s.cakeMinEntrySecs} s${within(s.cakeMinEntrySecs, B.cakeMinSecs.min, B.cakeMinSecs.max)} and its measured window at least ${s.cakeMinWindowSecs} s${within(s.cakeMinWindowSecs, B.cakeMinSecs.min, B.cakeMinSecs.max)}`,
    `subject floors: ${floors.join(", ")}`,
    `at most ${s.maxSubjects} subjects${within(s.maxSubjects, B.maxSubjects.min, B.maxSubjects.max)} and ${s.maxAnswers} answers${within(s.maxAnswers, B.maxAnswers.min, B.maxAnswers.max)}`,
    `the Pyth-failure switch ${failure}${reserve}`,
  ].join("; ");
}

/** The whole line for the instruction (the devnet build's only; read/clusters.ts). */
export function describeFormats(d: { formatsSection: FormatsSection }, admin: string, data: Uint8Array) {
  const text = `As the admin ${admin}, replace the formats section (the devnet build's question formats; every pot and Cake opened after it copies what it reads, those open keep theirs; it raises params_version, so an opening signed before it is refused and signed again): ${formatsText(d.formatsSection, data)}`;
  return { text, lamports: 0n };
}

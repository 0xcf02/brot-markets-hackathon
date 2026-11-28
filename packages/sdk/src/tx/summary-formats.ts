/**
 * Purpose: what the signed-bytes summary says for `admin_set_formats` (instruction 78, QUESTION-FORMATS-SPEC 1.0.2
 *          section 12): every field of the formats section the admin signs, in words, each with its code bound
 *          (`FormatsSection::validate`, state/config/formats/bounds.rs) and "the program refuses it" when outside, read
 *          from the very bytes (a flag byte that is neither 0 nor 1, a reserve byte that is not zero), so the admin
 *          sees the whole section the call replaces and what each field is (spec sections 7.10 and 12). It promises no
 *          effect this build does not have: it names what reads the section (`FORMATS_READ`; since Sprint 45, P-1's
 *          copy of the Pyth-failure switch at the three openings; since Sprint 46, the set flag and the public bits of
 *          kinds 9 and 10 and their sources, at their openings).
 * Version: 0.3.4 (Sprint 50, lane qw: the settlement reads none of it; 0.3.3, Sprint 49, lane qw: the pot's two openings among what reads the section; 0.3.2, Sprint 46, lane qw: `READS_NOW`'s kinds and sources from the SDK's mirror of the dispatch; 0.3.1,
 *          Sprint 46, lane qp's shared commit: the openings of kinds 9 and 10 read the set flag and the public bits;
 *          0.3.0, Sprint 45: P-1's copy at opening reads the switch; 0.2.0, Sprint 44's fix round)
 * Sprint:  44 (lane qw; the diff audit's L-1); 45; 46
 */
import { Format, ReaderKind, SubjectSource, type FormatsSection } from "../idl/generated/types";
import { formatBps } from "../read/format";
import { EXPANSION_READERS } from "../read/formats";
import { FORMATS_BOUNDS as B, FORMATS_READ, QUESTION_CONSTANTS } from "../read/questions-constants";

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

/**
 * The fix round (red team I4): kind 9 reads no config at resolution, so its grace is the compiled default
 * (values/clock/crossing.rs `place_read`, `COUNTER_GRACE_SECS_DEFAULT`), whatever this field holds.
 */
const CLOCK_GRACE = `this build's Clock campaigns, kind 9, use the compiled ${QUESTION_CONSTANTS.COUNTER_GRACE_SECS_DEFAULT} s, which this field does not change`;

/** `ReaderKind`'s names by byte; `public_kinds` may hold kinds 9 to 19 only. */
const KIND_NAMES = ReaderKind as unknown as Record<number, string>;

/** The formats section in words, from its decoded fields and the instruction's own bytes. */
export function formatsText(s: FormatsSection, data: Uint8Array): string {
  const flag = (at: number) => data[at];
  const set = flag(AT.set) === 1 ? "set" : `not set${REFUSED}`;
  const pyth = flag(AT.priceFailureHouse);
  const failure = pyth === 0 ? "off" : pyth === 1 ? "on" : `byte ${pyth}${REFUSED}`;
  const reserve = data.slice(AT.reserve, AT.end).every((byte) => byte === 0)
    ? ""
    : `; its reserve is not zero${REFUSED}`;
  const floors = s.subjectFloorsUsd
    .map((usd, i) => `${SubjectSource[i] ?? `source ${i}`} ${usd === 0n ? "zero (refuses the source)" : `US$${usd}`}`)
    .map((text, i) => text + (s.subjectFloorsUsd[i] > BigInt(B.subjectFloorUsdMax) ? REFUSED : ""));
  return [
    `the section ${set} (unset, every pot and every opening of kinds 9 to 19 is refused)`,
    `formats switched on: ${bitsText(s.formatsEnabled, Format as unknown as Record<number, string>, B.knownFormatBits)}`,
    `public kinds (a clear bit opens only through the house paths): ${bitsText(s.publicKinds, KIND_NAMES, B.publicKindBits)}`,
    `public sources (likewise): ${bitsText(s.publicSources, SubjectSource as unknown as Record<number, string>, B.knownSourceBits)}`,
    `the pot fee cap, Brot's fee when someone is right at most ${formatBps(s.feeCapBps)} of the entries, copied by each pot at opening${within(s.feeCapBps, B.feeCapBps.min, B.feeCapBps.max)}`,
    `the grace for price and stamp records ${s.priceGraceSecs} s${within(s.priceGraceSecs, B.priceGraceSecs.min, B.priceGraceSecs.max)}`,
    `the grace for counter and Clock records ${s.counterGraceSecs} s${within(s.counterGraceSecs, B.counterGraceSecs.min, B.counterGraceSecs.max)} (${CLOCK_GRACE})`,
    `the shortest entry period a Cake accepts ${s.cakeMinEntrySecs} s${within(s.cakeMinEntrySecs, B.cakeMinSecs.min, B.cakeMinSecs.max)} and the shortest measured window ${s.cakeMinWindowSecs} s${within(s.cakeMinWindowSecs, B.cakeMinSecs.min, B.cakeMinSecs.max)}`,
    `the subject floors: ${floors.join(", ")}`,
    `at most ${s.maxSubjects} subjects${within(s.maxSubjects, B.maxSubjects.min, B.maxSubjects.max)} and ${s.maxAnswers} answers${within(s.maxAnswers, B.maxAnswers.min, B.maxAnswers.max)}`,
    `the Pyth-failure switch (P-1) ${failure}: when on, the openings that read it copy it into a price campaign (kinds 0 and 8), and a Pyth failure there is Brot's failure${reserve}`,
  ].join("; ");
}

/** The expansion's kinds with a reader and their sources, from the SDK's mirror of the dispatch (read/formats.ts, held
 * to `has_reader` and `source_of` by tests/sdk/contract-clock-stake.test.ts). */
const READERS = Object.entries(EXPANSION_READERS).map(([kind, source]) => ({ kind, source: source as SubjectSource }));
const both = (items: string[]) =>
  items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
const KINDS_READ = both(READERS.map((r) => r.kind));
const SOURCES_READ = READERS.map((r) => SubjectSource[r.source]).join(", ");
/** Sprint 53 (`readers/subject_floor.rs`): every reader's source but the Clock's has its floor read at the opening, zero refusing it. */
const FLOORS_READ = both(READERS.filter((r) => r.source !== SubjectSource.Clock).map((r) => SubjectSource[r.source]));

/**
 * [PROP] What reads the section in this build (`FORMATS_READ`): since Sprint 45, P-1's copy at opening; since Sprint 46,
 * the openings of the kinds with a reader (`readers/expansion.rs`, `formats_for_opening`): today kinds 9 and 10.
 */
const READS_NOW = `stored in the config; of it, this build reads the Pyth-failure switch, which the three openings copy into each price campaign (kinds 0 and 8) opened after it, while a campaign opened before keeps what it holds; whether the section is set, which every opening of kinds ${KINDS_READ} needs; and the public bits of kinds ${KINDS_READ} and of their sources (${SOURCES_READ}), which a paid or credit opening of them needs while the house opens them without; since Sprint 53, the subject floors of ${FLOORS_READ}, each above zero for an opening of its kind, the house's too; since Sprint 47, a two-answer Cake's creation reads the format bits, the subject limit, and the graces and minimums it copies, and a wallet's opening of kind 19 needs its bit and each subject's source bit; since Sprint 49, a pot's two openings read the set flag, the format bits, the subject and answer limits, and the graces and minimums and the fee cap they copy, and a wallet's opening of a pot needs each subject's source bit; since Sprint 50, a pot's tally, snapshot, settlements and close read none of it, only what the pot copied at its opening; the typed guess and the formats after multiple choice and ranges come with later sprints`;
const NOTHING_READS = "stored in the config, and no instruction of this build reads it yet";

/** The whole line for the instruction (the devnet build's only; read/clusters.ts). */
export function describeFormats(d: { formatsSection: FormatsSection }, admin: string, data: Uint8Array) {
  const reads = FORMATS_READ ? READS_NOW : NOTHING_READS;
  const text = `As the admin ${admin}, replace the formats section of the devnet build (${reads}; it raises params_version, so an opening signed before it is refused and signed again): ${formatsText(d.formatsSection, data)}`;
  return { text, lamports: 0n };
}

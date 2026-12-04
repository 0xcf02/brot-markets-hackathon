/**
 * Purpose: a pot's question key as the program computes it (QUESTION-FORMATS-SPEC 1.0.5 sections 4.1, 4.2 and 8.2;
 *          programs/brot-markets/src/instructions/pots/content.rs): the compact content an opening names, expanded to the
 *          canonical 370 bytes the Cake stores (`expand_into`: `opens_at` the opening's minute, the values where the
 *          format reads them, every other field zero), the content hash (`content_hash`: kind 19's preimage, with the
 *          pot formats that hash their opening) and `sha256("pot", content_hash, currency)` (`pot_question_key`), the
 *          seed of the pot's address and of its question marker. tests/sdk/pot-key.test.ts compares it with the test
 *          kit's own oracle and tests/sdk/contract-pot-open.test.ts pins each body to the Rust source.
 * Version: 0.4.0 (Sprint 55: a counter's opening and field enter the key; 0.3.0, Sprint 51: a race on percent targets hashes its opening, the four formats hash their subjects' marks; 0.2.0, the fix round: a baseline question is one on prices, `hashes_opening(format, source)`; 0.1.0)
 * Sprint:  49 (lane qw: the pot in the SDK); 51
 *
 * [PROP, lane qp's] the key's tag is the text "pot" (the pot's seed), so it never meets a kind's key (a byte). `opens_at`
 * enters the hash on the 300 s grid for F4, F10 and F11 on prices (measured from a baseline: each opening measures its
 * own period); every other pair is a level question and hashes zero; a pot on stake pools hashes zero for both times.
 */
import { Format, SubjectSource, type CakeContentArgs } from "../idl/generated/types";
import { isCounterSource } from "./chain/counters";
import { cakeContentHash, MINUTE_GRID_SECS, onGrid, storedSubjects, type StoredSubject } from "./cake-key";
import type { Cluster } from "./clusters";
import { refuse } from "./errors";
import { POT_VALUES, type PotAsk } from "./pot-ask";
import { sha256 } from "./math/sha256";

const ZERO = "11111111111111111111111111111111" as CakeContentArgs["mint"];
const POT_TAG = Uint8Array.from("pot", (c) => c.charCodeAt(0));

/** `expand_into`: the canonical content of `ask` opened at chain time `now` in `currency`. */
export function potExpandedContent(ask: PotAsk, currency: number, now: bigint): CakeContentArgs {
  const v = [...(ask.values ?? []), ...Array<bigint>(POT_VALUES).fill(0n)].slice(0, POT_VALUES);
  const restZero = (from: number) => {
    if (v.slice(from).some((x) => x !== 0n)) refuse("CakeContentInvalid");
  };
  const none = { bounds: Array<bigint>(7).fill(0n), targets: Array<bigint>(4).fill(0n), threshold: 0n };
  const read = { ...none, guessMin: 0n, guessMax: 0n, guessStep: 0n };
  if (ask.format === Format.Race) {
    restZero(4);
    Object.assign(read, { targets: v.slice(0, 4) });
  } else if (ask.format === Format.Guess) {
    restZero(3);
    Object.assign(read, { guessMin: v[0]!, guessMax: v[1]!, guessStep: v[2]! });
  } else {
    Object.assign(read, { bounds: v.slice(0, 7), threshold: v[7]! });
  }
  return {
    opensAt: onGrid(now, MINUTE_GRID_SECS),
    deadlineAt: ask.deadlineAt,
    epochStart: ask.epochStart ?? 0n,
    epochEnd: ask.epochEnd ?? 0n,
    currency,
    orderDesc: ask.orderDesc ?? false,
    line: 0n,
    minGap: 0n,
    mint: ZERO,
    ruleHash: new Uint8Array(32),
    ...read,
  };
}

/**
 * `hashes_opening`: a question measured from a baseline, whose opening enters the hash: a format that compares changes,
 * on prices. A level question on stamps or the Clock hashes none, and so does a race on absolute targets and F9 (one pot per
 * question while its marker lives); a race on PERCENT targets (the subjects' `field` 1) is measured from a baseline too, and
 * hashes its opening (Sprint 51: `percent_race`, pots/content.rs).
 */
export const potHashesOpening = (format: Format, source: SubjectSource | undefined, field = 0): boolean =>
  // Sprint 54: a counter's baseline is read at the opening, whatever the format: each opening measures its own period.
  (source !== undefined && isCounterSource(source)) ||
  (source === SubjectSource.PythPrice &&
    (format === Format.MultipleChoice ||
      format === Format.HowMany ||
      format === Format.Ranking ||
      (format === Format.Race && field === 1)));

/** The subjects as the Cake stores them: a price's feed id from the cluster's list, any other source's account. */
export function potStoredSubjects(ask: PotAsk, cluster: Cluster): StoredSubject[] {
  // The four formats of Sprint 51 store each subject's `field` and `direction` and hash them (`shape_new::mark_subjects`).
  const marked =
    ask.format === Format.Race ||
    ask.format === Format.When ||
    ask.format === Format.HowMany ||
    ask.format === Format.Ranking;
  const subjects = ask.subjects.map((s) => ({
    source: s.source,
    group: s.group ?? 0,
    feedIndex: s.feedIndex ?? 0,
    pool: s.account,
    // A counter subject stores its field (`counters_birth::at_birth`) whatever the format, and the hash holds it.
    field: s.field,
  }));
  // A kind 19 Cake stores no marks (its shape refuses any): `storedSubjects` gives none, and only a pot's four formats add them here.
  const stored = storedSubjects({ format: ask.format, subjects, deadlineAt: ask.deadlineAt }, cluster);
  return marked
    ? stored.map((s, i) => ({ ...s, field: ask.subjects[i]!.field ?? 0, direction: ask.subjects[i]!.direction ?? 0 }))
    : stored;
}

/** `content_hash` of a pot's canonical content. */
export function potContentHash(ask: PotAsk, content: CakeContentArgs, subjects: readonly StoredSubject[]): Uint8Array {
  const counts = { format: ask.format, subjectCount: ask.subjects.length, answerCount: ask.answerCount };
  return cakeContentHash(counts, content, subjects, (format) =>
    potHashesOpening(format, subjects[0]?.source, subjects[0]?.field ?? 0),
  );
}

/** `pot_question_key`: `sha256("pot", content_hash, currency)`. */
export function potQuestionKey(contentHash: Uint8Array, currency: number): Uint8Array {
  if (contentHash.length !== 32) throw new RangeError("a content hash is 32 bytes");
  const message = new Uint8Array(POT_TAG.length + 33);
  message.set(POT_TAG, 0);
  message.set(contentHash, POT_TAG.length);
  message[POT_TAG.length + 32] = currency;
  return sha256(message);
}

/** The key a pot opening of `ask` at chain time `now` makes on `cluster`: the pot's and its marker's seed. */
export function potKeyOf(ask: PotAsk, currency: number, now: bigint, cluster: Cluster): Uint8Array {
  const content = potExpandedContent(ask, currency, now);
  return potQuestionKey(potContentHash(ask, content, potStoredSubjects(ask, cluster)), currency);
}

/**
 * Purpose: a kind 19 campaign's Cake as a read route (`/api/v1/campaigns/:address/cake?opening=`; QUESTION-FORMATS-SPEC
 *          1.0.3 sections 3.4, 4.1 and 9; Sprint 47, lane qs [PROP: the route's name and shape]), read only from the
 *          stored Cake events (cakes.ts), no RPC: what the Cake reads (its format, its subjects: source, field and key),
 *          its flags (a house demonstration, the manipulable sentence, an R3 subject), its opening and its deadline, and
 *          each subject's baseline and measure as recorded (value, slot, time, exponent), each with two marks the
 *          indexer derives, since `CakeRecorded` carries none: `stale`, a price record published more than 60 s
 *          (`CLOSE_MAX_GAP_SECONDS`) after its moment (`opens_at` for a baseline, `deadline_at` for a measure; a stake
 *          pool's record never is), and `exponent_changed`, a measure whose exponent is not its baseline's: the two
 *          marks the program's `cake_resolve` voids on (`StaleFeed`, `ExponentChanged`; record_sources.rs). Every record
 *          is `final: false` until a `CakeResolved` is stored, then `true`, with the result: its state, its winners
 *          (answer n for bit n: on kind 19 answer 0 is YES and answer 1 is NO; none on a void) and its void reason.
 *          `complete` is false while the Cake's own `seq` is not 0, 1, 2… JSON, integers as decimal strings. An
 *          opening of another kind, or one whose `CakeCreated` is not stored, is a 404.
 *          Since Sprint 48 (the site's open items of Sprint 47), what the creating `cake_create` signed and the event
 *          does not carry, served only when it rebuilds the event's content hash (../cake-content.ts), `null`
 *          otherwise: each subject's `group` (a duel's side, 0 for A and 1 for B; 0 on F2), `order_desc` (F3: group
 *          0's change must be the lower one), F2's `line` with its unit (`bps` of a rate's change, or `lamports` of
 *          summed growth on pool sizes; `null` on a duel, which reads no line) and a pool question's `epochs` (E0, E1;
 *          `null` on prices) [PROP]. The house-demonstration flag is `flags.house_demo` (Sprint 47).
 * Version: 0.2.0 (Sprint 48: the groups, `order_desc`, the line and its unit, the epochs; 0.1.0)
 * Sprint:  47 (the Cake and kind 19, lane qs); 48 (lane qs)
 *
 * The campaign's `CampaignResolved.observed` (kind 19's winners' bits, zero on a void) is never served, here or by any
 * other route, as a measured value: the winners come from the Cake's own `CakeResolved`.
 */
import { getAddressDecoder, type ReadonlyUint8Array } from "@solana/kit";
import { CAKE_FLAGS, CakeState, cakeWinners, Format, SubjectSource, VoidReason } from "@brot/sdk/read";

import { contentOf, storedCakeCreate, type CakeContentFacts } from "../cake-content";
import { cakeAt, openedPlace } from "../cakes";
import type { CakeEvent } from "../cake-events";
import type { Store } from "../db/store";
import { freshness } from "./queries";
import { Refusal } from "./refusal";

/** `CLOSE_MAX_GAP_SECONDS` (constants/close.rs): a price published later than this after its moment is stale. */
export const STALE_AFTER_SECONDS = 60n;

type Recorded = { value: string; slot: string; time: string; exponent: number; stale: boolean } & {
  exponent_changed: boolean;
  final: boolean;
};
type Records = { baseline: Recorded | null; measure: Recorded | null };
const WHAT = ["baseline", "measure"] as const;

const hex = (bytes: ArrayLike<number>) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

/** The subject's key: a Pyth price's feed id in hex, any other source's account in base58. */
const keyOf = (source: number, key: ReadonlyUint8Array): string =>
  source === SubjectSource.PythPrice ? hex(key) : getAddressDecoder().decode(key);

/** The records of `count` subjects folded from the Cake's `CakeRecorded`s, unmarked. */
function recordsOf(events: readonly CakeEvent[], count: number) {
  const out: Records[] = Array.from({ length: count }, () => ({ baseline: null, measure: null }));
  for (const event of events) {
    if (event.name !== "CakeRecorded" || event.data.what > 1) continue;
    const d = event.data;
    for (let i = 0; i < count; i++) {
      if (((d.subjects >>> i) & 1) === 0) continue;
      out[i]![WHAT[d.what]!] = {
        ...{ value: d.values[i]!.toString(), slot: d.slots[i]!.toString(), time: d.times[i]!.toString() },
        ...{ exponent: d.exponents[i]!, stale: false, exponent_changed: false, final: false },
      };
    }
  }
  return out;
}

export function cakeAnswer(store: Store, campaign: string, opening: number) {
  const row = store.db
    .query("SELECT kind, metric_account FROM campaigns WHERE address = ? AND opening = ?")
    .get(campaign, opening) as { kind: string; metric_account: string } | null;
  if (row === null || row.kind !== "CakeAnswer") throw new Refusal(404, "not_found", "This opening reads no Cake");
  const place = openedPlace(store, campaign, opening);
  const generation = place === null ? null : cakeAt(store, row.metric_account, place, campaign);
  if (generation === null) throw new Refusal(404, "not_found", "This opening's Cake is not indexed yet");
  const c = generation.created.data;
  const events = generation.events.map((p) => p.event);
  const count = Math.min(c.subjectCount, c.subjects.length);
  const records = recordsOf(events, count);
  const kept = storedCakeCreate(store.db, generation.created.key.signature, Number(generation.created.key.ixIndex));
  const facts = kept === null ? null : contentOf(c, kept);
  const resolved = events.find((e) => e.name === "CakeResolved");
  const seqs = [c.seq, ...events.flatMap((e) => (e.name === "CakeReleased" ? [] : [e.data.seq]))];
  const subjects = c.subjects.slice(0, count).map((s, i) => {
    const { baseline, measure } = records[i]!;
    const price = s.source === SubjectSource.PythPrice;
    const late = (r: Recorded, at: bigint) => price && BigInt(r.time) - at > STALE_AFTER_SECONDS;
    if (baseline) baseline.stale = late(baseline, c.opensAt);
    if (measure) measure.stale = late(measure, c.deadlineAt);
    if (measure && baseline) measure.exponent_changed = measure.exponent !== baseline.exponent;
    for (const r of [baseline, measure]) if (r) r.final = resolved !== undefined;
    return {
      source: SubjectSource[s.source] ?? "unknown",
      field: s.field,
      key: keyOf(s.source, s.key),
      group: facts?.groups[i] ?? null,
      baseline,
      measure,
    };
  });
  return {
    ...freshness(store),
    ...{ campaign, opening, cake: row.metric_account },
    complete: seqs.every((seq, i) => seq === BigInt(i)),
    ...{ format: Format[c.format] ?? "unknown", answer_count: c.answerCount, content_hash: hex(c.contentHash) },
    flags: {
      house_demo: (c.flags & CAKE_FLAGS.houseDemo) !== 0,
      manipulable: (c.flags & CAKE_FLAGS.manipulable) !== 0,
      ledger: (c.flags & CAKE_FLAGS.ledger) !== 0,
    },
    ...{ opens_at: c.opensAt.toString(), deadline_at: c.deadlineAt.toString() },
    ...contentFields(facts, c.format, c.subjects[0]?.source),
    created_slot: generation.created.slot.toString(),
    subjects,
    result: resolved?.name === "CakeResolved" ? resultOf(resolved.data, c.answerCount) : null,
    released: events.some((e) => e.name === "CakeReleased"),
  };
}

const POOLS: readonly number[] = [SubjectSource.StakePoolYield, SubjectSource.StakePoolSize];

/** `order_desc`, F2's line in its unit and a pool question's epochs, from the verified content; all null without it. */
function contentFields(facts: CakeContentFacts | null, format: Format, source: SubjectSource | undefined) {
  if (facts === null) return { order_desc: null, line: null, epochs: null };
  const unit = source === SubjectSource.StakePoolSize ? "lamports" : "bps";
  return {
    order_desc: facts.orderDesc,
    line: format === Format.OverUnder ? { value: facts.line.toString(), unit } : null,
    epochs:
      source !== undefined && POOLS.includes(source)
        ? { start: facts.epochStart.toString(), end: facts.epochEnd.toString() }
        : null,
  };
}

type Resolved = Extract<CakeEvent, { name: "CakeResolved" }>["data"];

/** The Cake's result: its state, its winners (answer indexes) and its void reason, and when it was resolved. */
function resultOf(d: Resolved, answerCount: number) {
  const voided = d.state === CakeState.Void;
  return {
    state: CakeState[d.state] ?? "unknown",
    winners: voided ? [] : cakeWinners({ winners: d.winners, answerCount }),
    void_reason: voided ? (VoidReason[d.voidReason] ?? "unknown") : null,
    ...{ resolved_at: d.resolvedAt.toString(), resolved_slot: d.resolvedSlot.toString() },
  };
}

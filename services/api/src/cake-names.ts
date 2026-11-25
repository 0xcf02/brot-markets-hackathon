/**
 * Purpose: a live kind 19 campaign's `cake`, what names its answers on a card without a second request
 *          (QUESTION-FORMATS-SPEC 1.0.5 sections 4.1 and 9; Sprint 49, lane qs [PROP: the field's name and shape]), as
 *          the indexer serves it on each item of its openings route (services/indexer/src/api/cake-names.ts, which
 *          says what each field means and when it is `null`): `format`, `deadline_at`, `subjects` (`source`, `field`,
 *          `key`, `group`), `order_desc`, `line` (`value`, `unit`) and `epochs` (`start`, `end`). The read API copies
 *          it onto `/api/v1/campaigns` and `/api/v1/campaigns/:address` (dto.ts) and adds nothing of its own: this
 *          file only checks the indexer's answer, field by field, and rebuilds it from the checked values, so nothing
 *          else the indexer might send rides along. Anything it does not know (a missing field, another type, a unit
 *          that is neither `bps` nor `lamports`, more than ten subjects) gives `null`, never a part of a name.
 * Version: 0.1.0
 * Sprint:  49 (lane qs: kind 19's names on list items)
 */

export type CakeNames = {
  format: string;
  deadline_at: string;
  subjects: { source: string; field: number; key: string; group: number | null }[];
  order_desc: boolean | null;
  line: { value: string; unit: "bps" | "lamports" } | null;
  epochs: { start: string; end: string } | null;
};

/** The program's `MAX_SUBJECTS`: a Cake reads at most ten subjects. */
const MAX_SUBJECTS = 10;
const WORD = /^[A-Za-z0-9]{1,32}$/;
const COUNT = /^\d{1,20}$/;
const SIGNED = /^-?\d{1,40}$/;
const KEY = /^(?:[0-9a-f]{64}|[1-9A-HJ-NP-Za-km-z]{32,44})$/;

type Fields = Record<string, unknown>;
const fields = (v: unknown): Fields | null =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Fields) : null;
const text = (v: unknown, shape: RegExp): v is string => typeof v === "string" && shape.test(v);
const byte = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 255;

function subjectOf(raw: unknown): CakeNames["subjects"][number] | null {
  const { source, field, key, group } = fields(raw) ?? {};
  if (!text(source, WORD) || !byte(field) || !text(key, KEY)) return null;
  if (group !== null && !byte(group)) return null;
  return { source, field, key, group };
}

function lineOf(raw: unknown): CakeNames["line"] | undefined {
  if (raw === null) return null;
  const { value, unit } = fields(raw) ?? {};
  if (!text(value, SIGNED) || (unit !== "bps" && unit !== "lamports")) return undefined;
  return { value, unit };
}

function epochsOf(raw: unknown): CakeNames["epochs"] | undefined {
  if (raw === null) return null;
  const { start, end } = fields(raw) ?? {};
  return text(start, COUNT) && text(end, COUNT) ? { start, end } : undefined;
}

/** The indexer's `cake` of one opening, checked and rebuilt; `null` for `null`, an absent field or anything unknown. */
export function parseCakeNames(raw: unknown): CakeNames | null {
  const { format, deadline_at, subjects: list, order_desc, line: rawLine, epochs: rawEpochs } = fields(raw) ?? {};
  if (!text(format, WORD) || !text(deadline_at, SIGNED)) return null;
  if (!Array.isArray(list) || list.length === 0 || list.length > MAX_SUBJECTS) return null;
  const subjects = list.map(subjectOf).filter((s) => s !== null);
  const [line, epochs] = [lineOf(rawLine), epochsOf(rawEpochs)];
  if (subjects.length !== list.length || line === undefined || epochs === undefined) return null;
  if (order_desc !== null && typeof order_desc !== "boolean") return null;
  return { format, deadline_at, subjects, order_desc, line, epochs };
}

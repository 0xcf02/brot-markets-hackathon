/**
 * Purpose: a live kind 19 campaign's `cake`, what names its answers on a card without a second request
 *          (QUESTION-FORMATS-SPEC 1.0.5 sections 4.1 and 9; Sprint 49, lane qs [PROP: the field's name and shape]), as
 *          the indexer serves it on each item of its openings route (services/indexer/src/api/cake-names.ts, which
 *          says what each field means and when it is `null`): `format`, `deadline_at`, `subjects` (`source`, `field`,
 *          `key`, `group`), `order_desc`, `line` (`value`, `unit`) and `epochs` (`start`, `end`). The read API copies
 *          it onto `/api/v1/campaigns` and `/api/v1/campaigns/:address` (dto.ts) and adds nothing of its own: this
 *          file only checks the indexer's answer, field by field, and rebuilds it from the checked values, so nothing
 *          else the indexer might send rides along. It checks values, not only shapes (the fix round, red team L2 and
 *          diff audit 3), and anything it does not know gives `null`, never a part of a name:
 *            - `format` is `OverUnder` or `Duel`, and each subject's `source` is `PythPrice`, `StakePoolYield` or
 *              `StakePoolSize`: the indexer's `"unknown"` for a value its build does not name is never passed on;
 *            - a subject's `key` is a 64-digit lowercase hex feed id on a price and a base58 account on a pool;
 *              `group` is 0, 1 or `null`; `field` a byte; at least one subject and at most ten (the program's
 *              `MAX_SUBJECTS`);
 *            - `deadline_at` is a positive Unix time; `line` is `null` on a duel and, on an over/under, `null` or a
 *              signed decimal with a unit that is `bps` or `lamports`; `epochs` are `null` unless every subject is a
 *              stake pool;
 *            - `order_desc` is a boolean or `null`.
 *          The campaign's own deadline is compared in dto.ts (the program forces the two equal). `house_demo` (the
 *          opening's flag) is a boolean or `null` (the indexer cannot tell): `parseHouseDemo`.
 * Version: 0.2.0 (Sprint 49's fix round: closed lists and values, `house_demo`; 0.1.0)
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
const FORMATS: readonly string[] = ["OverUnder", "Duel"];
const SOURCES: readonly string[] = ["PythPrice", "StakePoolYield", "StakePoolSize"];
const PRICE = "PythPrice";
const COUNT = /^\d{1,20}$/;
const SIGNED = /^-?\d{1,40}$/;
const FEED = /^[0-9a-f]{64}$/;
const ACCOUNT = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

type Fields = Record<string, unknown>;
const fields = (v: unknown): Fields | null =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Fields) : null;
const text = (v: unknown, shape: RegExp): v is string => typeof v === "string" && shape.test(v);
const byte = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 255;
const named = (v: unknown, list: readonly string[]): v is string => typeof v === "string" && list.includes(v);

function subjectOf(raw: unknown): CakeNames["subjects"][number] | null {
  const { source, field, key, group } = fields(raw) ?? {};
  if (!named(source, SOURCES) || !byte(field) || !text(key, source === PRICE ? FEED : ACCOUNT)) return null;
  if (group !== null && group !== 0 && group !== 1) return null;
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
  if (!named(format, FORMATS) || !text(deadline_at, COUNT) || BigInt(deadline_at) <= 0n) return null;
  if (!Array.isArray(list) || list.length === 0 || list.length > MAX_SUBJECTS) return null;
  const subjects = list.map(subjectOf).filter((s) => s !== null);
  const [line, epochs] = [lineOf(rawLine), epochsOf(rawEpochs)];
  if (subjects.length !== list.length || line === undefined || epochs === undefined) return null;
  if (order_desc !== null && typeof order_desc !== "boolean") return null;
  if (line !== null && format !== "OverUnder") return null;
  if (epochs !== null && subjects.some((s) => s.source === PRICE)) return null;
  return { format, deadline_at, subjects, order_desc, line, epochs };
}

/** The indexer's `house_demo` of one opening: a boolean, or `null` (it cannot tell) for anything else. */
export const parseHouseDemo = (raw: unknown): boolean | null => (typeof raw === "boolean" ? raw : null);

/**
 * Purpose: the Build log form as the team types it (every figure a string, each list one line per item) and the two
 *          ways back to a week: `checked`, WeekInput's verdict for saving (the first wrong field named), and
 *          `forPreview`, a lenient week for drawing the card while typing (a blank or wrong figure reads 0, blank
 *          lines are dropped, at most three lines kept). Pure, for the form and the tests.
 * Version: 0.1.0
 * Sprint:  the build log (outside the roadmap; asked by Lucas on 2026-11-06)
 */
import { LIST_MAX, WeekInput } from "./schemas";

export const NUMBER_FIELDS = [
  "week",
  "bakers",
  "campaigns",
  "talking",
  "confirmed",
  "discord",
  "x",
  "waitlist",
  "bugsFixed",
] as const;
export type NumberField = (typeof NUMBER_FIELDS)[number];

export type FormState = Record<NumberField, string> & { starts: string; releases: string; bugs: string };

export function formOf(w: WeekInput): FormState {
  return {
    week: String(w.week),
    starts: w.starts,
    bakers: String(w.bakers),
    campaigns: String(w.campaigns),
    talking: String(w.partners.talking),
    confirmed: String(w.partners.confirmed),
    discord: String(w.community.discord),
    x: String(w.community.x),
    waitlist: String(w.community.waitlist),
    bugsFixed: String(w.bugsFixed),
    releases: w.releases.join("\n"),
    bugs: w.bugs.join("\n"),
  };
}

/** A whole number as typed ("1,240", "1.240" and "1 240" read 1240); NaN for anything else. */
const whole = (s: string) => {
  const t = s.replace(/[\s,._]/g, "");
  return /^\d+$/.test(t) ? Number(t) : Number.NaN;
};
const lines = (s: string) =>
  s
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

function candidate(f: FormState, n: (s: string) => number, list: (s: string) => string[]) {
  return {
    week: n(f.week),
    starts: f.starts,
    bakers: n(f.bakers),
    campaigns: n(f.campaigns),
    partners: { talking: n(f.talking), confirmed: n(f.confirmed) },
    community: { discord: n(f.discord), x: n(f.x), waitlist: n(f.waitlist) },
    bugsFixed: n(f.bugsFixed),
    releases: list(f.releases),
    bugs: list(f.bugs),
  };
}

/** The form's own field for a schema path: the last named part ("partners.talking" → talking, "bugs.2" → bugs). */
export const fieldOfPath = (path: string) =>
  path
    .split(".")
    .filter((p) => !/^\d+$/.test(p))
    .at(-1) ?? "";

export type Checked = { ok: true; week: WeekInput } | { ok: false; field: string; message: string };

export function checked(f: FormState): Checked {
  const parsed = WeekInput.safeParse(candidate(f, whole, lines));
  if (parsed.success) return { ok: true, week: parsed.data };
  const issue = parsed.error.issues[0];
  return { ok: false, field: issue?.path.map(String).join(".") ?? "", message: issue?.message ?? "not valid" };
}

const SOME_MONDAY = "2026-01-05";

export function forPreview(f: FormState): WeekInput {
  const n = (s: string) => {
    const v = whole(s);
    return Number.isFinite(v) ? v : 0;
  };
  const week = candidate(f, n, (s) => lines(s).slice(0, LIST_MAX));
  const starts = /^\d{4}-\d{2}-\d{2}$/.test(f.starts) ? f.starts : SOME_MONDAY;
  return { ...week, week: Math.max(1, week.week), starts };
}

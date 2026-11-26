/**
 * Purpose: the question of Sprint 51's four formats as one sentence (QUESTION-FORMATS-SPEC 1.0.6 sections 6.8 to 6.11 and 14), from
 *          plain facts that the live page reads from the pot's Cake (`factsOfCake`) and the closed page from the read API's route
 *          (`factsOfRoute`): a race, "Which gets there first" (a percent race by its section 14 words, "Who rises 10% first" and
 *          "Who falls 10% first", the percent from the question), when (periods said as dates, never a calendar week), how many
 *          (the minimum change M always printed, 0% by default) and a ranking (the order of three). Never "race", "devnet",
 *          "long", "short", "odds" or "over/under". English only; every sentence here is [PROP] but section 14's own. Pure.
 * Version: 0.1.0
 * Sprint:  51 (lane qw)
 */
import {
  cakeSubjectName,
  feedLabel,
  feedSymbol,
  formatBps,
  formatScaled,
  FORMAT_TEMPLATES,
  Format,
  formatUtc,
  SubjectSource,
  usedSubjects,
  type Cake,
} from "@brot/sdk/read";
import type { PotAnswer } from "@brot/sdk/schemas";

/** The facts a question of the four formats is told from. */
export type NewFacts = {
  format: "Race" | "When" | "HowMany" | "Ranking";
  /** The answers' names, in the question's own order. */
  answers: string[];
  /** The subjects' names, in the question's own order. */
  subjects: string[];
  deadline: bigint;
  /** On house curves (a demonstration): each subject graduates instead of reaching a price. */
  stamps: boolean;
  /** A race: each subject's way and target text, `null` where it cannot be said. */
  targets?: { up: boolean; percent: boolean; text: string | null }[];
  /** F9: what is awaited, and its number. */
  when?: { kind: "slot" | "epoch" | "stamp"; value: string | null };
  /** F10: the way and the minimum change in bps (`null` where the route did not say it). */
  count?: { higher: boolean; mBps: number | null };
};

/** "A, B or C"; with `plain` off a name that holds "or" itself ("0 or 1") makes it "A, B, or C", so the last "or" is plainly the list's. */
const listed = (names: readonly string[], word = "or", plain = true) => {
  if (names.length < 2) return names.join("");
  const comma = !plain && names.some((n) => n.includes(` ${word} `)) ? "," : "";
  return `${names.slice(0, -1).join(", ")}${comma} ${word} ${names[names.length - 1]}`;
};
/** A period's name inside a sentence: "Before 2026-12-03" is "before 2026-12-03" there. */
const inLine = (name: string) => name.replace(/^(Before|Not by) /, (w) => w.toLowerCase());
/** A whole number with thousands separators: "530,000,000". */
const grouped = (digits: string | null) =>
  digits !== null && /^\d+$/.test(digits) ? BigInt(digits).toLocaleString("en-US") : "?";
const percent = (bps: number) =>
  formatBps(bps)
    .replace(/(\.\d*?)0+%$/, "$1%")
    .replace(/\.%$/, "%");

/** A price target as a person reads it: "US$80", "US$70,000", at the feed's exponent; `null` when the exponent is unknown. */
export function targetText(value: bigint, exponent: number | null): string | null {
  if (exponent === null) return null;
  const [whole, fraction = ""] = formatScaled(value, exponent).split(".");
  const trimmed = fraction.replace(/0+$/, "");
  return `US$${BigInt(whole!).toLocaleString("en-US")}${trimmed ? `.${trimmed}` : ""}`;
}

/** One subject of a race as a phrase: "SOL at or above US$80", "SOL down 5%". */
function raceSubject(name: string, t: NonNullable<NewFacts["targets"]>[number] | undefined): string {
  if (!t || t.text === null) return `${name} at its target`;
  if (t.percent) return `${name} ${t.up ? "up" : "down"} ${t.text}`;
  return `${name} at or ${t.up ? "above" : "below"} ${t.text}`;
}

/** The question's sentence from its facts; its "?" stays. */
export function newQuestionLine(f: NewFacts): string {
  const date = formatUtc(f.deadline);
  if (f.format === "Race") {
    if (f.stamps) return `Which graduates first by ${date}: ${listed(f.subjects)}, or none?`;
    const t = f.targets ?? [];
    const same =
      t.length > 0 && t.every((x) => x.percent && x.up === t[0]!.up && x.text === t[0]!.text && x.text !== null);
    if (same)
      return `Who ${t[0]!.up ? "rises" : "falls"} ${t[0]!.text} first by ${date}: ${listed(f.subjects)}, or none?`;
    return `Which gets there first by ${date}: ${listed(f.subjects.map((s, i) => raceSubject(s, t[i])))}, or none?`;
  }
  if (f.format === "When") {
    const w = f.when;
    const periods = listed(f.answers.map(inLine));
    if (w?.kind === "slot") return `In which period does the network pass slot ${grouped(w.value)}: ${periods}?`;
    if (w?.kind === "epoch") {
      // Periods named by date are days; named with their times they are instants, and the question is not about a day.
      const days = !f.answers.some((a) => a.includes(" UTC"));
      return `${days ? "On which day" : "In which period"} does epoch ${w.value ?? "?"} start: ${periods}?`;
    }
    if (w?.kind === "stamp" || f.stamps) return `In which period does the house curve graduate: ${periods}?`;
    // The route named no view: the kind's name alone, never a wrong sentence (a Clock question is not about a curve).
    return `When: ${periods}?`;
  }
  if (f.format === "HowMany") {
    const ranges = listed(f.answers, "or", false);
    if (f.stamps) return `How many of ${listed(f.subjects, "and")} graduate by ${date}: ${ranges}?`;
    const c = f.count;
    // The program counts a price strictly past M ([ORCH under delegation 2026-11-26]): no clause at M = 0 ("a price that ends equal
    // does not count" is the page's note), "by more than M%" above it, and the minimum's own name when the route did not say it.
    const clause =
      c === undefined || c.mBps === null
        ? " by more than its minimum change"
        : c.mBps > 0
          ? ` by more than ${percent(c.mBps)}`
          : "";
    return `How many of ${listed(f.subjects, "and")} end ${date} ${c?.higher === false ? "lower" : "higher"} than at the opening${clause}: ${ranges}?`;
  }
  return FORMAT_TEMPLATES.F11.en
    .replace("{a}", f.subjects[0] ?? "?")
    .replace("{b}", f.subjects[1] ?? "?")
    .replace("{c}", f.subjects[2] ?? "?")
    .replace("{date}", date);
}

/** The facts of a Cake of the four formats, with its answers' names; `null` for any other format. */
export function factsOfCake(cake: Cake, answers: readonly string[]): NewFacts | null {
  const names: Partial<Record<Format, NewFacts["format"]>> = {
    [Format.Race]: "Race",
    [Format.When]: "When",
    [Format.HowMany]: "HowMany",
    [Format.Ranking]: "Ranking",
  };
  const format = names[cake.format];
  if (!format) return null;
  const used = usedSubjects(cake);
  const stamps = used[0]?.source === SubjectSource.DbcGraduation;
  const facts: NewFacts = {
    format,
    answers: [...answers],
    subjects: used.map((s) => cakeSubjectName(s) ?? "an unlisted feed"),
    deadline: cake.content.deadlineAt,
    stamps,
  };
  if (format === "Race") {
    facts.targets = used.map((s, i) => {
      const percentTarget = s.field === 1;
      const value = BigInt(cake.content.targets[i] ?? 0n);
      const text = percentTarget
        ? percent(Number(value))
        : stamps
          ? null
          : targetText(value, cake.records[i]?.exponent ?? null);
      return { up: s.direction === 0, percent: percentTarget, text };
    });
  }
  if (format === "When")
    facts.when = stamps
      ? { kind: "stamp", value: null }
      : used[0]?.field === 1
        ? { kind: "epoch", value: cake.content.epochStart.toString() }
        : { kind: "slot", value: cake.content.threshold.toString() };
  if (format === "HowMany") facts.count = { higher: !cake.content.orderDesc, mBps: Number(cake.content.threshold) };
  return facts;
}

/** The facts of a closed pot from its route, or `null` for any other format or a route that names too little. */
export function factsOfRoute(p: Pick<PotAnswer, "names" | "view">, answers: readonly string[]): NewFacts | null {
  const n = p.names;
  const format = n && (["Race", "When", "HowMany", "Ranking"] as const).find((x) => x === n.format);
  if (!n || !format) return null;
  const subjects = n.subjects.map((s) => {
    if (s.source === "DbcGraduation") return s.key ? `Curve ${s.key.slice(0, 4)}…${s.key.slice(-4)}` : "a curve";
    const symbol = s.key ? feedSymbol(s.key) : null;
    return symbol ? feedLabel(symbol).replace(/\/USD$/, "") : "an unlisted feed";
  });
  const stamps = n.subjects[0]?.source === "DbcGraduation";
  const facts: NewFacts = { format, answers: [...answers], subjects, deadline: BigInt(n.deadline_at), stamps };
  const v = p.view;
  if (format === "Race" && v?.kind === "race")
    facts.targets = v.subjects.map((s) => ({
      up: s.direction === "up",
      percent: s.target?.kind === "percent",
      text: !s.target
        ? null
        : s.target.kind === "percent"
          ? percent(Number(s.target.value))
          : // Each subject's own scale (feeds differ): the route's per-target exponent, else the touch's, else the pot's one.
            targetText(BigInt(s.target.value), s.target.exponent ?? s.touch?.exponent ?? n.exponent ?? null),
    }));
  if (format === "When" && v?.kind === "when") facts.when = { kind: v.target.kind, value: v.target.value ?? null };
  if (format === "HowMany")
    facts.count = {
      higher: v?.kind === "count" ? v.direction === "higher" : !n.order_desc,
      mBps: v?.kind === "count" ? v.threshold_bps : null,
    };
  return facts;
}

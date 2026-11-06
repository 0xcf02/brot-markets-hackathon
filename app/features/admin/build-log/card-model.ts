/**
 * Purpose: what the weekly card says, as plain data, from the saved weeks and the one being shown: the week's number
 *          and dates, the hero figure (bakers) with its change since the week before and the line of the last eight
 *          weeks, the four tiles (campaigns, partner projects, community, bugs fixed), the two lists, and the post's
 *          caption with @brotmarkets and #buildinpublic, kept under X's 280 characters. Pure: the canvas
 *          (draw-card.ts) and the tests read the same model.
 * Version: 0.1.0
 * Sprint:  the build log (outside the roadmap; asked by Lucas on 2026-11-06)
 */
import type { WeekInput } from "./schemas";

export const HANDLE = "@brotmarkets";
export const HASHTAG = "#buildinpublic";
export const SITE = "brot.markets";
const X_LIMIT = 280;
const SPARK_WEEKS = 8;

export type Tile = { label: string; value: string; note: string };

export type CardModel = {
  title: string;
  dates: string;
  hero: { label: string; value: string; note: string };
  /** The bakers of up to eight weeks, oldest first, this week last; fewer than three draws no line. */
  spark: number[];
  tiles: [Tile, Tile, Tile, Tile];
  releases: string[];
  bugs: string[];
  caption: string;
};

const num = (n: number) => n.toLocaleString("en-US");

/** "+41", "−3" or "no change"; null when there is no week before. */
export function change(now: number, before: number | undefined): string | null {
  if (before === undefined) return null;
  const d = now - before;
  if (d === 0) return "no change";
  return d > 0 ? `+${num(d)}` : `−${num(-d)}`;
}

const community = (w: WeekInput) => w.community.discord + w.community.x + w.community.waitlist;
const partners = (w: WeekInput) => w.partners.talking + w.partners.confirmed;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Nov 2 – 8, 2026", or "Oct 27 – Nov 2, 2026" across a month. */
export function weekDates(starts: string): string {
  const a = new Date(`${starts}T00:00:00Z`);
  const b = new Date(a.getTime() + 6 * 86_400_000);
  const left = `${MONTHS[a.getUTCMonth()]} ${a.getUTCDate()}`;
  const right =
    a.getUTCMonth() === b.getUTCMonth() ? `${b.getUTCDate()}` : `${MONTHS[b.getUTCMonth()]} ${b.getUTCDate()}`;
  return `${left} – ${right}, ${b.getUTCFullYear()}`;
}

/** The post's text: the week, three figures, the first release, the handle and the tag, within 280 characters. */
export function captionOf(w: WeekInput, bakersChange: string | null): string {
  const figures = [
    `${num(w.bakers)} bakers${bakersChange && bakersChange !== "no change" ? ` (${bakersChange})` : ""}`,
    `${num(w.campaigns)} campaigns`,
    `${num(w.bugsFixed)} bugs fixed`,
  ].join(" · ");
  const head = `Brot build log, week ${w.week}`;
  const tail = `${SITE}\n${HANDLE} ${HASHTAG}`;
  const full = [head, figures, `Shipped: ${w.releases[0]}`, tail].join("\n\n");
  return full.length <= X_LIMIT ? full : [head, figures, tail].join("\n\n");
}

/** The card for `week`, against the saved weeks (any order); the week before is the one numbered `week - 1`. */
export function cardModel(week: WeekInput, saved: readonly WeekInput[]): CardModel {
  const byNumber = new Map(saved.map((w) => [w.week, w]));
  byNumber.set(week.week, week);
  const before = byNumber.get(week.week - 1);
  const spark: number[] = [];
  for (let n = week.week - SPARK_WEEKS + 1; n <= week.week; n++) {
    const w = byNumber.get(n);
    if (w) spark.push(w.bakers);
  }
  const bakersChange = change(week.bakers, before?.bakers);
  const note = (c: string | null) => (c === null ? "first week" : c === "no change" ? c : `${c} this week`);
  return {
    title: `BUILD LOG · WEEK ${String(week.week).padStart(2, "0")}`,
    dates: weekDates(week.starts),
    hero: { label: "BAKERS IN THE BETA", value: num(week.bakers), note: note(bakersChange) },
    spark: spark.length >= 3 ? spark : [],
    tiles: [
      { label: "CAMPAIGNS OPENED", value: num(week.campaigns), note: note(change(week.campaigns, before?.campaigns)) },
      {
        label: "PARTNER PROJECTS",
        value: num(partners(week)),
        note: `${num(week.partners.confirmed)} confirmed`,
      },
      {
        label: "COMMUNITY",
        value: num(community(week)),
        note: note(change(community(week), before ? community(before) : undefined)),
      },
      { label: "BUGS FIXED", value: num(week.bugsFixed), note: "this week" },
    ],
    releases: week.releases,
    bugs: week.bugs,
    caption: captionOf(week, bakersChange),
  };
}

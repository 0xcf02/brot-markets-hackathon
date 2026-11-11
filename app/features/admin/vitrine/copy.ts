/**
 * Purpose: the Vitrine tab's words (the panel is in English): the refusals, the conveyor's steps as a loaf browning,
 *          a lead's stages (cold, warm, hot, call, won, lost), the feed's events, the numbers' formats, and Baked's
 *          one line on top of the page. Baked's line is a pure function of the overview, in a fixed order of urgency
 *          (the oven off, the guard close to its line, investors waiting on a Croissant, hot leads, the leakiest step,
 *          else today's count), so the same numbers always say the same thing and the test can hold it.
 * Version: 0.2.0 (2026-11-03: "Asked" split into Deck and Croissant)
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02)
 */
import type { Overview, StepName } from "./schemas";

export const VITRINE = {
  title: "Vitrine",
  intro: "The outreach, from the first email to the table: what went out, who bit, who is waiting on us.",
};

export const REFUSALS = {
  admin_off: "The team panel is not configured on this server.",
  cross_origin: "Only the panel's own pages may change the outreach.",
  signed_out: "Your session ended. Sign in again.",
  vitrine_off: "Vitrine is not configured on this server (ADMIN_VITRINE_URL).",
  vitrine_down: "Vitrine did not answer properly. Try again in a minute.",
  not_found: "That is not something the panel can change.",
  invalid: "That change is not valid.",
} as const;

export const NETWORK_FAILURE = "The request did not reach the server. Check the connection and try again.";

export const UNAVAILABLE = {
  not_configured: "Vitrine is not configured on this server: set ADMIN_VITRINE_URL and its token for the site.",
  unreachable: "Vitrine is not answering on this machine. Is brot-vitrine running?",
  refused: "Vitrine refused the panel: the token the site sends is not the one it expects.",
  malformed: "Vitrine answered in a shape this panel does not know: the two releases differ.",
  rejected: "Vitrine refused the request.",
} as const;

/** The conveyor: each step a loaf a little more baked, from dough (0) to the table (8). */
export const STEP: Record<StepName, { label: string; note: string; bake: number }> = {
  sent: { label: "Sent", note: "left our outbox", bake: 0 },
  delivered: { label: "Delivered", note: "reached an inbox", bake: 1 },
  opened: { label: "Opened", note: "the pixel loaded", bake: 2 },
  clicked: { label: "Clicked", note: "followed a link", bake: 3 },
  welcome: { label: "Visited", note: "landed on /welcome", bake: 4 },
  deck: { label: "Deck", note: "opened a deck", bake: 5 },
  croissant: { label: "Croissant", note: "asked for the Croissant", bake: 6 },
  hot: { label: "Hot", note: "scored as hot", bake: 7 },
  table: { label: "At the table", note: "in a call, or won", bake: 8 },
};

const STAGE: Record<string, string> = {
  cold: "Cold",
  warm: "Warm",
  hot: "Hot",
  call: "In conversation",
  won: "Won",
  lost: "Lost",
};
export const stageOf = (s: string) => STAGE[s] ?? s;

const CROISSANT: Record<string, string> = { requested: "Asked, waiting on us", approved: "Released", denied: "Denied" };
export const croissantOf = (s: string) => CROISSANT[s] ?? s;

/** A feed event in words; an unknown type is shown as it is, its underscores as spaces. */
const EVENT: Record<string, string> = {
  click: "clicked a link",
  gate: "passed the deck's gate",
  form: "sent the form",
  croissant: "asked for the Croissant",
  schedule: "booked a call",
  reply: "replied",
  unsubscribe: "unsubscribed",
  open: "opened an email",
  screen: "read a slide",
  video: "watched the film",
};
export const eventOf = (type: string) => EVENT[type] ?? type.replaceAll("_", " ");

const NUMBER = new Intl.NumberFormat("en-US");
export const whole = (n: number) => NUMBER.format(n);
export const pct = (r: number | null, digits = 1) => (r === null ? "—" : `${(r * 100).toFixed(digits)}%`);
export const share = (part: number, of: number) => (of > 0 ? part / of : null);
export const hours = (h: number | null) =>
  h === null ? "—" : h < 1 ? `${Math.round(h * 60)} min` : h < 48 ? `${h.toFixed(1)} h` : `${(h / 24).toFixed(1)} days`;

export type Pose = "approve" | "deadpan" | "impatient" | "point" | "skeptical" | "sulking" | "tapping" | "tired";
export type Line = { pose: Pose; text: string };

export function bakedSays(o: Overview): Line {
  const { oven, conveyor, counter } = o;
  if (oven.paused)
    return {
      pose: "sulking",
      text: `The oven is off${oven.reason ? `: ${oven.reason}` : ""}. Nothing goes out until someone resumes it.`,
    };
  const g = oven.guard;
  if (g.bounceRate !== null && g.sample >= g.minSample && g.bounceRate >= g.maxBounce * 0.75)
    return {
      pose: "impatient",
      text: `Bounces are at ${pct(g.bounceRate)}, close to the ${pct(g.maxBounce, 0)} line where the oven stops itself.`,
    };
  const waiting = counter.filter((l) => l.croissant?.status === "requested").length;
  if (waiting > 0)
    return {
      pose: "tapping",
      text:
        waiting === 1
          ? "One investor asked for the Croissant and is waiting on us."
          : `${waiting} investors asked for the Croissant and are waiting on us.`,
    };
  const hot = counter.filter((l) => l.stage === "hot").length;
  if (hot > 0)
    return { pose: "point", text: `${hot} hot lead${hot === 1 ? "" : "s"} on the counter. Someone call them.` };
  if (conveyor.leakiest)
    return {
      pose: "skeptical",
      text: `Most of the dough falls off at "${STEP[conveyor.leakiest].label}". That is the step to fix.`,
    };
  if (oven.sentToday === 0) return { pose: "tired", text: "Nothing has gone out today yet." };
  return { pose: "approve", text: `${whole(oven.sentToday)} of ${whole(oven.capToday)} out today. Steady.` };
}

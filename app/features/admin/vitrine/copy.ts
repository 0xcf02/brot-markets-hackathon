/**
 * Purpose: the Vitrine tab's words (the panel is in English): the refusals, the conveyor's steps as a loaf browning,
 *          a lead's stages (cold, warm, hot, call, won, lost), the feed's events (a call by its step), the oven's
 *          queue, the counter's reply and call, what the page counts and what it cannot see, and the numbers'
 *          formats. Baked's one line on top of the page is in copy-baked.ts, split from here on 2026-11-03 to keep
 *          both files short.
 * Version: 0.3.0 (2026-11-03: link scanners named, Call asked, replies, the queue, open calls; Baked's line moved to
 *          copy-baked.ts; 0.2.0, 2026-11-03: "Asked" split into Deck and Croissant)
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02)
 */
import type { StepName } from "./schemas";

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

/** The conveyor: each step a loaf a little more baked, from dough (0) to the table (9). */
export const STEP: Record<StepName, { label: string; note: string; bake: number }> = {
  sent: { label: "Sent", note: "left our outbox", bake: 0 },
  delivered: { label: "Delivered", note: "reached an inbox", bake: 1 },
  opened: { label: "Opened", note: "the pixel loaded", bake: 2 },
  clicked: { label: "Clicked", note: "followed a link, link scanners included", bake: 3 },
  welcome: { label: "Visited", note: "their browser ran /welcome", bake: 4 },
  deck: { label: "Deck", note: "opened a deck", bake: 5 },
  croissant: { label: "Croissant", note: "asked for the Croissant", bake: 6 },
  call: { label: "Call asked", note: "proposed two call times", bake: 7 },
  hot: { label: "Hot", note: "scored as hot", bake: 8 },
  table: { label: "At the table", note: "in a call, or won", bake: 9 },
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
  schedule: "moved on a call",
  reply: "replied to an email",
  unsubscribe: "unsubscribed",
  open: "opened an email",
  screen: "read a slide",
  video: "watched the film",
};
const SCHEDULE: Record<string, string> = {
  asked: "proposed two call times",
  confirmed: "has a call booked",
  reproposed: "was asked for other call times",
};
export function eventOf(type: string, detail: Record<string, unknown> = {}) {
  if (type === "schedule" && typeof detail.step === "string" && SCHEDULE[detail.step]) return SCHEDULE[detail.step];
  return EVENT[type] ?? type.replaceAll("_", " ");
}

/** The oven's queue: null means Vitrine may not read brot_due yet (a grant), so it says "unknown", never 0. */
export const QUEUE = {
  due: "Due now",
  blocked: "Past due, no approved text",
  unknown: "unknown (Vitrine cannot read brot_due)",
  none: "none",
} as const;

/** The counter's words for a reply and an open call request (decided by Bernardo in Discord, not here). */
export const COUNTER = {
  replied: "Replied",
  call: "Call asked, waiting on Bernardo",
  times: "Proposed",
  or: "or",
  decide: "Bernardo picks one in #internal-chat.",
} as const;

/** The blind-spots card: what the page now counts and how, what it still cannot see, and the machine's pulse. */
export const SPOTS = {
  countedTitle: "Counted now",
  blindTitle: "Still blind",
  counted: [
    [
      "Replies",
      "the mailbox reader files each reply as a person's or an automatic one; a person's reaches the feed and the counter",
    ],
    [
      "Calls asked",
      "an investor's two proposed times are the conveyor's \"Call asked\" and wait on the counter for Bernardo",
    ],
    [
      "Link scanners",
      "clicks include corporate security scanners; Visited counts only people whose browser ran the page",
    ],
  ],
  blind: [
    ["Discord ↔ lead", "a verified member is not matched to a lead yet"],
    ["App visits", "Umami counts the site, not the app under /dev0x"],
  ],
  replies: "People who replied",
  auto: (n: number) => `and ${whole(n)} with only an automatic answer (out of office)`,
  pulse: {
    listmonk: "Last Listmonk event",
    welcome: "Last /welcome event",
    mailbox: "Last mailbox read",
    since: "Counting since",
    suppressed: "Suppressed addresses",
  },
} as const;

const NUMBER = new Intl.NumberFormat("en-US");
export const whole = (n: number) => NUMBER.format(n);
export const pct = (r: number | null, digits = 1) => (r === null ? "—" : `${(r * 100).toFixed(digits)}%`);
export const share = (part: number, of: number) => (of > 0 ? part / of : null);
export const hours = (h: number | null) =>
  h === null ? "—" : h < 1 ? `${Math.round(h * 60)} min` : h < 48 ? `${h.toFixed(1)} h` : `${(h / 24).toFixed(1)} days`;

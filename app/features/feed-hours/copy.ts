/**
 * Purpose: the site's words for gold and stock price campaigns' hours (QUESTION-FORMATS-SPEC 1.0.2 sections 7.10 and
 *          14, P-1c): why the creation box refuses an opening or a deadline when the price is not updated (outside the
 *          weekday hours, a US holiday, an early close, past the site's list), and the campaign page's flag on a
 *          campaign whose deadline falls then. English, the site's language (W-1), the flag with its Portuguese.
 * Version: 0.1.0
 * Sprint:  45 (lane qw)
 *
 * The specification words none of these. Each is a proposal [PROP] for the founders, listed in the session log. The
 * refusals show, as every refusal of the box does, since the box must say why it stops; the flag shows nowhere until
 * the founders confirm it (`confirmed: false`), as Sprint 44 did for `ExponentChanged`'s sentence.
 */
import { FEED_WINDOWS, type Words } from "@brot/sdk/read";

import type { ClosedHours } from "./calendar";

/** A second of the UTC day as HH:MM. */
const hhmm = (secs: number) =>
  `${String(Math.floor(secs / 3_600)).padStart(2, "0")}:${String(Math.floor((secs % 3_600) / 60)).padStart(2, "0")}`;
/** A class's window in words, from the program's own numbers (the SDK's `FEED_WINDOWS`), never typed here. */
const span = (h: ClosedHours) => `${hhmm(FEED_WINDOWS[h].start)} to ${hhmm(FEED_WINDOWS[h].end)}`;

/** The price a class names, and its weekday hours in UTC. */
const SUBJECT: Record<ClosedHours, string> = { Gold: "gold", Equities: "this stock" };
const HOURS: Record<ClosedHours, string> = {
  Gold: `Monday to Friday, ${span("Gold")} UTC`,
  Equities: `Monday to Friday, ${span("Equities")} UTC`,
};
const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** [PROP] The program's own refusal (`OutsideMarketWindow`) in general words, its tag first, for any place showing it. */
export const OUTSIDE_HOURS = [
  "Outside hours",
  `Gold and stock prices are updated only Monday to Friday, inside fixed UTC hours (gold ${span("Gold")}, stocks ${span("Equities")}): a campaign on one opens and ends inside them.`,
] as const;

/** [PROP] Each refusal's text and its short tag, for the opening (now) or the deadline. */
export const HOURS_REFUSALS = {
  openingOutside: (h: ClosedHours) =>
    [
      `Campaigns on ${SUBJECT[h]} open only ${HOURS[h]}, while its price is updated. Try again then.`,
      "Outside hours",
    ] as const,
  deadlineOutside: (h: ClosedHours) =>
    [
      `The deadline must fall ${HOURS[h]}, while the price of ${SUBJECT[h]} is updated. Pick another time.`,
      "Outside hours",
    ] as const,
  holiday: (h: ClosedHours, date: string, opening: boolean) =>
    [
      opening
        ? `${cap(SUBJECT[h])}'s price is not updated today, ${date}, a US holiday. Campaigns on it open again on the next weekday.`
        : `${cap(SUBJECT[h])}'s price is not updated on ${date}, a US holiday. Pick another day for the deadline.`,
      "US holiday",
    ] as const,
  earlyClose: (h: ClosedHours, date: string, at: string, opening: boolean) =>
    [
      opening
        ? `On ${date} ${SUBJECT[h]}'s price stops at ${at} UTC, an early close. Campaigns on it open again on the next weekday.`
        : `On ${date} ${SUBJECT[h]}'s price stops at ${at} UTC, an early close. Pick an earlier deadline or another day.`,
      "Early close",
    ] as const,
  pastCalendar: (last: string, opening: boolean) =>
    [
      `The site's list of US holidays runs through ${last}, so it cannot tell whether this price is updated later. ${opening ? "Campaigns on it open again once the list is extended." : "Pick a deadline on or before then."}`,
      "Past the list",
    ] as const,
};

/**
 * [PROP] The campaign page's flag on a gold or stock price campaign whose deadline falls when its price is not updated.
 * `confirmed: false`: no page shows it until the founders confirm it (./closed-day-note.tsx gates on it).
 */
export const CLOSED_DAY_FLAG: Words & { proposed: true; confirmed: boolean } = {
  en: "This campaign's deadline falls when its price is not updated (a weekend, a US holiday or after an early close), so it may end voided. Brot's site does not open campaigns with such a deadline.",
  pt: "O prazo desta campanha cai num horário em que o preço dela não é atualizado (fim de semana, feriado nos EUA ou depois de um fechamento antecipado), então ela pode terminar anulada. O site da Brot não abre campanhas com um prazo assim.",
  proposed: true,
  confirmed: false,
};

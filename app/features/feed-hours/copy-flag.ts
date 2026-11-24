/**
 * Purpose: the campaign page's flag on a gold or stock price campaign (QUESTION-FORMATS-SPEC 1.0.2 section 7.10, P-1c:
 *          "the site flags any campaign on such a day that it did not open"): one short line and a tip the reader opens
 *          (the site's `InfoTip`), for a deadline known to fall while the price is paused, or minutes before
 *          (./closed-days.ts, `knownClosed`), and for a deadline past the site's list, which it cannot tell. English on
 *          the page.
 * Version: 0.3.0 (Sprint 46's fix round: one short line and a tip, FD 2026-11-24, wording by the orchestrator; 0.2.0,
 *          Sprint 46: confirmed; 0.1.0, Sprint 45's fix round: the "cannot tell" variant)
 * Sprint:  45 (lane qw); 46
 *
 * [FD 2026-11-24, wording by the orchestrator] The founder found the two confirmed sentences too long and asked for one
 * short line and a shorter tip, all in English. The page draws them where `knownClosed` says so (./closed-day-note.tsx
 * gates on `confirmed`). The line keeps the `Words` type, so its Portuguese stays beside it, shown nowhere; the tip is
 * English only. In D-m's words: the exchanges' holidays.
 */
import type { Words } from "@brot/sdk/read";

import { CALENDAR_LAST_DAY } from "./calendar";

/** A flag's line (both languages, as `Words` asks) and its tip, in English. */
export type FlagWords = Words & { tip: string; proposed: true; confirmed: boolean };

/** A deadline known closed: at night, on a weekend, on a US exchange holiday, after an early close or minutes before. */
export const CLOSED_DAY_FLAG: FlagWords = {
  en: "This deadline may fall while the price is paused.",
  pt: "Este prazo pode cair enquanto o preço está pausado.",
  tip: "Gold and stock prices pause at night, on weekends, on US exchange holidays and after early closes. A deadline in a pause, or minutes before one, may end the campaign voided.",
  proposed: true,
  confirmed: true,
};

/** A deadline past the site's list of closures: the site cannot tell. */
export const CANNOT_TELL_FLAG: FlagWords = {
  en: "We can't tell if the price is live at this deadline.",
  pt: "Não sabemos dizer se o preço está ativo neste prazo.",
  tip: `This deadline is past our list of US exchange holidays, which ends on ${CALENDAR_LAST_DAY}.`,
  proposed: true,
  confirmed: true,
};

/** What the tip's "i" says to a screen reader. */
export const FLAG_TIP_LABEL = "About this deadline";

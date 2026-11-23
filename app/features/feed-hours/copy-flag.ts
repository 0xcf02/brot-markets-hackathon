/**
 * Purpose: the campaign page's flag on a gold or stock price campaign (QUESTION-FORMATS-SPEC 1.0.2 section 7.10, P-1c:
 *          "the site flags any campaign on such a day that it did not open"), in English with the Portuguese beside it:
 *          a deadline known to fall when its price is not updated, or minutes before it stops (./closed-days.ts,
 *          `knownClosed`), and a deadline outside the site's list, which it cannot tell.
 * Version: 0.1.0 (Sprint 45's fix round: out of ./copy.ts; the second sentence dropped, false for campaigns the site
 *          opened before the calendar (red team M-1, privacy 2); the "cannot tell" variant (L-7))
 * Sprint:  45 (lane qw)
 *
 * Both sentences are proposals [PROP], public once shown: `confirmed: false`, so no page draws either until the
 * founders confirm it (./closed-day-note.tsx gates on it), as Sprint 44 did for `ExponentChanged`'s sentence. Their
 * confirmation is a precondition of P-1's switch (session log, open items). In D-m's words: the exchanges' holidays.
 */
import type { Words } from "@brot/sdk/read";

import { CALENDAR_FIRST_DAY, CALENDAR_LAST_DAY } from "./calendar";

export type FlagWords = Words & { proposed: true; confirmed: boolean };

/** [PROP] A deadline known closed: a weekend span, a US exchange holiday, after an early close or minutes before it. */
export const CLOSED_DAY_FLAG: FlagWords = {
  en: "This campaign's deadline falls when its price is not updated, or minutes before it stops (a weekend, a US exchange holiday, an early close), so it may end voided.",
  pt: "O prazo desta campanha cai num horário em que o preço dela não é atualizado, ou minutos antes de parar (fim de semana, feriado das bolsas dos EUA, fechamento antecipado), então ela pode terminar anulada.",
  proposed: true,
  confirmed: false,
};

/** [PROP] A deadline outside the site's list of closures: the site cannot tell. */
export const CANNOT_TELL_FLAG: FlagWords = {
  en: `This campaign's deadline falls outside the site's list of US exchange holidays (${CALENDAR_FIRST_DAY} to ${CALENDAR_LAST_DAY}), so the site cannot tell whether its price is updated then.`,
  pt: `O prazo desta campanha cai fora da lista de feriados das bolsas dos EUA do site (${CALENDAR_FIRST_DAY} a ${CALENDAR_LAST_DAY}), então o site não sabe se o preço dela é atualizado nessa data.`,
  proposed: true,
  confirmed: false,
};

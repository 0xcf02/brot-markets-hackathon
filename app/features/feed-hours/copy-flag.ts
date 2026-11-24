/**
 * Purpose: the campaign page's flag on a gold or stock price campaign (QUESTION-FORMATS-SPEC 1.0.2 section 7.10, P-1c:
 *          "the site flags any campaign on such a day that it did not open"), in English with the Portuguese beside it:
 *          a deadline known to fall when its price is not updated, or minutes before it stops (./closed-days.ts,
 *          `knownClosed`), and a deadline outside the site's list, which it cannot tell.
 * Version: 0.2.0 (Sprint 46: both confirmed, FD 2026-11-24; 0.1.0, Sprint 45's fix round: out of ./copy.ts; the second
 *          sentence dropped (red team M-1, privacy 2); the "cannot tell" variant (L-7))
 * Sprint:  45 (lane qw); 46
 *
 * Both sentences were this lane's proposals; the founder confirmed both [FD 2026-11-24: "ok para aviso de dia
 * fechado"], so the page draws them where `knownClosed` says so (./closed-day-note.tsx gates on `confirmed`). Their
 * confirmation was a precondition of P-1's switch. In D-m's words: the exchanges' holidays.
 */
import type { Words } from "@brot/sdk/read";

import { CALENDAR_FIRST_DAY, CALENDAR_LAST_DAY } from "./calendar";

export type FlagWords = Words & { proposed: true; confirmed: boolean };

/** [FD 2026-11-24] A deadline known closed: a weekend span, a US exchange holiday, after an early close or before it. */
export const CLOSED_DAY_FLAG: FlagWords = {
  en: "This campaign's deadline falls when its price is not updated, or minutes before it stops (a weekend, a US exchange holiday, an early close), so it may end voided.",
  pt: "O prazo desta campanha cai num horário em que o preço dela não é atualizado, ou minutos antes de parar (fim de semana, feriado das bolsas dos EUA, fechamento antecipado), então ela pode terminar anulada.",
  proposed: true,
  confirmed: true,
};

/** [FD 2026-11-24] A deadline outside the site's list of closures: the site cannot tell. */
export const CANNOT_TELL_FLAG: FlagWords = {
  en: `This campaign's deadline falls outside the site's list of US exchange holidays (${CALENDAR_FIRST_DAY} to ${CALENDAR_LAST_DAY}), so the site cannot tell whether its price is updated then.`,
  pt: `O prazo desta campanha cai fora da lista de feriados das bolsas dos EUA do site (${CALENDAR_FIRST_DAY} a ${CALENDAR_LAST_DAY}), então o site não sabe se o preço dela é atualizado nessa data.`,
  proposed: true,
  confirmed: true,
};

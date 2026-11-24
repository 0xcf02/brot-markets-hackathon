/**
 * Purpose: the site's words for when Brot opens gold and stock price campaigns (QUESTION-FORMATS-SPEC 1.0.2 sections
 *          7.10 and 14, P-1c): why the creation box refuses an opening or a deadline (outside the weekday hours Brot
 *          accepts, a US exchange holiday, an early close, too near the end of today's hours to land, outside the site's
 *          list), in English, the site's language (W-1), with the Portuguese kept beside it. The page's flag is in
 *          ./copy-flag.ts.
 * Version: 0.2.1 (Sprint 46: confirmed, FD 2026-11-24, the words unchanged; 0.2.0, Sprint 45's fix round: Brot's rule,
 *          never a claim about when prices are updated; "US exchange holiday"; the last-minute refusal; the early
 *          close's margin; outside the list on both ends)
 * Sprint:  45 (lane qw); 46
 *
 * The specification words none of these. This lane proposed them and the founder confirmed them [FD 2026-11-24: "ok
 * para os textos noos no site"]; they show, as every refusal of the box does, since the box must say why it stops.
 * D-m's words are ruled out here as in all the site's copy (tests/site/copy-vocabulary.test.ts), so a holiday is the
 * exchanges' and a session theirs.
 */
import { FEED_WINDOWS, type Words } from "@brot/sdk/read";

import type { ClosedHours } from "./calendar";
import { EARLY_CLOSE_MARGIN_SECONDS } from "./closed-days";

/** A second of the UTC day as HH:MM. */
export const hhmm = (secs: number) =>
  `${String(Math.floor(secs / 3_600)).padStart(2, "0")}:${String(Math.floor((secs % 3_600) / 60)).padStart(2, "0")}`;
/** A class's window, from the program's own numbers (the SDK's `FEED_WINDOWS`), never typed here. */
const span = (h: ClosedHours, to: string) => `${hhmm(FEED_WINDOWS[h].start)} ${to} ${hhmm(FEED_WINDOWS[h].end)}`;
const MARGIN_MINUTES = Number(EARLY_CLOSE_MARGIN_SECONDS / 60n);

/** What a class names: in English "gold", "this stock"; in Portuguese a campaign's ("de ouro") and a price's ("do ouro"). */
const EN: Record<ClosedHours, string> = { Gold: "gold", Equities: "this stock" };
const PT: Record<ClosedHours, { campaign: string; price: string }> = {
  Gold: { campaign: "de ouro", price: "do ouro" },
  Equities: { campaign: "desta ação", price: "desta ação" },
};

/** A refusal's words and its short tag. */
export type HoursWords = Words & { tag: string };

/** [FD 2026-11-24] The program's own refusal (`OutsideMarketWindow`) in general words, for any place that shows it. */
export const OUTSIDE_HOURS: HoursWords = {
  tag: "Outside hours",
  en: `Brot opens gold and stock campaigns only Monday to Friday, inside fixed UTC hours that fall within their exchanges' sessions in every season (gold ${span("Gold", "to")}, stocks ${span("Equities", "to")}), and not on US exchange holidays or after early closes: such a campaign opens and ends inside them.`,
  pt: `A Brot só abre campanhas de ouro e de ações de segunda a sexta, dentro de horários fixos em UTC que caem dentro das sessões das bolsas em todas as estações do ano (ouro das ${span("Gold", "às")}, ações das ${span("Equities", "às")}), e não em feriados das bolsas dos EUA nem depois de um fechamento antecipado: uma campanha assim abre e termina dentro deles.`,
};

/** [FD 2026-11-24] Each refusal of the box, for the opening (now) or the deadline. */
export const HOURS_REFUSALS = {
  openingOutside: (h: ClosedHours): HoursWords => ({
    tag: "Outside hours",
    en: `Brot opens campaigns on ${EN[h]} only Monday to Friday, ${span(h, "to")} UTC. Try again then.`,
    pt: `A Brot só abre campanhas ${PT[h].campaign} de segunda a sexta, das ${span(h, "às")} UTC. Tente de novo nesse horário.`,
  }),
  deadlineOutside: (h: ClosedHours): HoursWords => ({
    tag: "Outside hours",
    en: `A campaign on ${EN[h]} must end Monday to Friday, ${span(h, "to")} UTC. Pick another time.`,
    pt: `Uma campanha ${PT[h].campaign} precisa terminar de segunda a sexta, das ${span(h, "às")} UTC. Escolha outro horário.`,
  }),
  lastMinute: (h: ClosedHours, at: string): HoursWords => ({
    tag: "Too late today",
    en: `It is too close to ${at} UTC, when Brot stops opening campaigns on ${EN[h]} today, for an opening to land in time. Try again on the next weekday.`,
    pt: `Falta pouco para as ${at} UTC, quando a Brot para de abrir campanhas ${PT[h].campaign} hoje, e uma abertura não chegaria a tempo. Tente de novo no próximo dia útil.`,
  }),
  holiday: (h: ClosedHours, date: string, opening: boolean): HoursWords => ({
    tag: "US exchange holiday",
    en: opening
      ? `The price of ${EN[h]} is not updated today, ${date}, a US exchange holiday. Campaigns on it open again on the next weekday.`
      : `The price of ${EN[h]} is not updated on ${date}, a US exchange holiday. Pick another day for the deadline.`,
    pt: opening
      ? `O preço ${PT[h].price} não é atualizado hoje, ${date}, feriado das bolsas dos EUA. As campanhas sobre esse preço voltam a abrir no próximo dia útil.`
      : `O preço ${PT[h].price} não é atualizado em ${date}, feriado das bolsas dos EUA. Escolha outro dia para o prazo.`,
  }),
  earlyClose: (h: ClosedHours, date: string, at: string, opening: boolean): HoursWords => ({
    tag: "Early close",
    en: opening
      ? `On ${date} the price of ${EN[h]} stops at ${at} UTC, an early close. Campaigns on it open again on the next weekday.`
      : `On ${date} the price of ${EN[h]} stops at ${at} UTC, an early close, so a deadline must come at least ${MARGIN_MINUTES} minutes before it. Pick an earlier deadline or another day.`,
    pt: opening
      ? `Em ${date} o preço ${PT[h].price} para às ${at} UTC, num fechamento antecipado. As campanhas sobre esse preço voltam a abrir no próximo dia útil.`
      : `Em ${date} o preço ${PT[h].price} para às ${at} UTC, num fechamento antecipado, então o prazo precisa vir pelo menos ${MARGIN_MINUTES} minutos antes. Escolha um prazo mais cedo ou outro dia.`,
  }),
  offCalendar: (first: string, last: string, opening: boolean): HoursWords => ({
    tag: "Off the list",
    en: opening
      ? `The site's list of US exchange holidays covers ${first} to ${last}, so it cannot tell whether this price is updated now. Campaigns on it open again once the list is extended.`
      : `The site's list of US exchange holidays covers ${first} to ${last}, so it cannot tell whether this price is updated on that date. Pick a deadline on or before ${last}.`,
    pt: opening
      ? `A lista de feriados das bolsas dos EUA do site vai de ${first} a ${last}, então ele não sabe se este preço é atualizado agora. As campanhas sobre esse preço voltam a abrir quando a lista for estendida.`
      : `A lista de feriados das bolsas dos EUA do site vai de ${first} a ${last}, então ele não sabe se este preço é atualizado nessa data. Escolha um prazo até ${last}.`,
  }),
};

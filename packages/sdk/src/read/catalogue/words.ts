/**
 * Purpose: the site's words of QUESTION-FORMATS-SPEC 1.0.2 section 14, verbatim, in English and Portuguese, as data the
 *          catalogue and the pages share: the manipulable sentences by who can move the number, the house demo's, the
 *          Clock's, the two-answer labels, the race's, the tie's, entering, the Cake, the measured period, the time
 *          weight, the elapsed time, the empty answer and "falls most". Founder decisions, but the time weight's
 *          second sentence, a proposal G-Q kept (section 14): nothing here is reworded.
 *          No word of a format shows on a page while its switch is off (section 12).
 * Version: 0.1.0
 * Sprint:  44 (lane qw)
 */

/** A sentence in both languages the site offers (English, and Portuguese where it is offered: W-1). */
export type Words = { readonly en: string; readonly pt: string };

/**
 * Who can move the number a question reads, by source (section 14, F-09 option 2 [FD 2026-11-17]): a third party with
 * money (a donation to a stake pool's reserve, a deposit, a delegation), or the account's own operator.
 */
export type Mover = "anyone-with-money" | "operator";

export const MANIPULABLE: Readonly<Record<Mover, Words>> = {
  "anyone-with-money": {
    en: "Anyone with money can move this number",
    pt: "Qualquer pessoa com dinheiro pode mover este número",
  },
  operator: {
    en: "Whoever operates this account can move this number",
    pt: "Quem opera esta conta pode mover este número",
  },
};

/** The rest of section 14's table, verbatim; `<answer>`, `X` and the dates are the page's to fill. */
export const SITE_WORDS = {
  above: { en: "Above", pt: "acima" },
  below: { en: "Below", pt: "abaixo" },
  race: { en: "Which gets there first", pt: "qual chega primeiro" },
  raceRises: { en: "Who rises 10% first", pt: "quem sobe 10% primeiro" },
  raceFalls: { en: "Who falls 10% first", pt: "quem cai 10% primeiro" },
  tieTwo: { en: "The tied answers win", pt: "as duas respostas ganham" },
  tieMany: { en: "The tied answers win", pt: "as respostas empatadas ganham" },
  join: { en: "Join <answer>", pt: "Entrar em <resposta>" },
  cake: { en: "Cake", pt: "Bolo" },
  period: { en: "From the opening (date, time) to <date>", pt: "da abertura (data e hora) até a data X" },
  weight: {
    en: "The earlier you join, the more each SOL receives.",
    pt: "quem entra mais cedo recebe mais por SOL.",
  },
  weightNow: {
    en: "Joining now, each SOL counts as X: even if you are right, you may get back less than you put in",
    pt: "Entrando agora, cada SOL vale X: mesmo acertando, você pode receber menos do que entrou",
  },
  elapsed: {
    en: "X% of the period has passed: joining now, you have seen part of it",
    pt: "X% do período já passou: quem entra agora já viu parte dele",
  },
  emptyAnswer: {
    en: "No one on this answer yet: if it wins, each SOL receives X",
    pt: "ninguém nesta resposta: se ela ganhar, cada SOL recebe X",
  },
  fallsMost: { en: "The smallest change, which can be a rise", pt: "a menor variação, que pode ser uma alta" },
  houseDemo: { en: "Demo: Brot controls this account", pt: "demonstração: a Brot controla esta conta" },
  clock: {
    en: "The network's pace makes this answer close to predictable",
    pt: "o ritmo da rede deixa esta resposta quase previsível",
  },
} as const satisfies Record<string, Words>;

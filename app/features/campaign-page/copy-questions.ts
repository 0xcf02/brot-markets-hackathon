/**
 * Purpose: the campaign page's words that the question expansion adds (QUESTION-FORMATS-SPEC 1.0.2 sections 3.2, 3.4
 *          and 14), in English, the site's language (W-1), with the Portuguese kept beside it: the manipulable sentence
 *          by rule on today's kinds, from the SDK's catalogue (section 14, verbatim), and the public reason of a void
 *          for a changed Pyth exponent (`VoidReason` 9).
 * Version: 0.2.0 (Sprint 46: the void sentence confirmed, FD 2026-11-24; 0.1.1, the fix round: unshown until confirmed)
 * Sprint:  44 (lane qw); 46
 *
 * The specification words no sentence for `ExponentChanged`: lane qp wrote the English below and this lane the
 * Portuguese, and the founder confirmed both without their last sentence, which named the cause [FD 2026-11-24: the
 * sentence approved, then "we don't need to say the cause is Brot's", in translation]. The money rule is unchanged: a
 * house failure, everything back (the refund lines under it
 * say so). Only the devnet build's pots and kind 19 record that reason, and both stay switched off.
 */
import { manipulableSentence, type ReaderKind, type Words } from "@brot/sdk/read";

/**
 * [FD 2026-11-24] `ExponentChanged`, a house failure in every table (section 3.4): everything comes back.
 * copy-states.ts shows it on a void of that reason, as it gates on `confirmed`.
 */
export const EXPONENT_CHANGED: Words & { proposed: true; confirmed: boolean } = {
  en: "The price feed changed its scale between the start and the end of the question, so the two prices can't be compared.",
  pt: "O feed de preço mudou de escala entre o início e o fim da pergunta, então os dois preços não podem ser comparados.",
  proposed: true,
  confirmed: true,
};

/**
 * The manipulable sentence a campaign of `kind` carries on its page (section 14: who can move the number, by source),
 * in English; `null` when its source is not moved cheaply, or its sentence waits for the founders (the SDK's
 * `MANIPULABLE_KINDS`).
 */
export const manipulableNotice = (kind: ReaderKind): string | null => manipulableSentence(kind)?.en ?? null;

/** [PROP] What a campaign of a kind the site does not draw shows, in place of its page (kind 16 is closed in the program and never opens). */
export const NO_PAGE = {
  title: "This campaign has no page here",
  text: "This site does not draw this kind of campaign.",
} as const;

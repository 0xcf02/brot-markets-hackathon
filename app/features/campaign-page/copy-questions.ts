/**
 * Purpose: the campaign page's words that the question expansion adds (QUESTION-FORMATS-SPEC 1.0.2 sections 3.2, 3.4
 *          and 14), in English, the site's language (W-1), with the Portuguese kept beside it: the manipulable sentence
 *          by rule on today's kinds, from the SDK's catalogue (section 14, verbatim), and the public reason of a void
 *          for a changed Pyth exponent (`VoidReason` 9).
 * Version: 0.1.1 (the fix round: the void sentence unshown until confirmed)
 * Sprint:  44 (lane qw)
 *
 * The specification words no sentence for `ExponentChanged`: the one below is a proposal [PROP], listed for the
 * founders (lane qp wrote its English; this lane keeps it and adds the Portuguese). Only the devnet build's pots and
 * kind 19 record that reason, and both stay switched off, so no page can show it yet.
 */
import { manipulableSentence, type ReaderKind, type Words } from "@brot/sdk/read";

/**
 * [PROP] `ExponentChanged`, a house failure in every table (section 3.4): everything comes back. `confirmed: false`:
 * no page shows it until the founders confirm it (copy-states.ts gates on it, as the manipulable sentence does).
 */
export const EXPONENT_CHANGED: Words & { proposed: true; confirmed: boolean } = {
  en: "The price feed changed its scale between the start and the end of the question, so the two prices can't be compared. The cause is counted as Brot's.",
  pt: "O feed de preço mudou de escala entre o início e o fim da pergunta, então os dois preços não podem ser comparados. A causa conta como da Brot.",
  proposed: true,
  confirmed: false,
};

/**
 * The manipulable sentence a campaign of `kind` carries on its page (section 14: who can move the number, by source),
 * in English; `null` when its source is not moved cheaply, or its sentence waits for the founders (the SDK's
 * `MANIPULABLE_KINDS`).
 */
export const manipulableNotice = (kind: ReaderKind): string | null => manipulableSentence(kind)?.en ?? null;

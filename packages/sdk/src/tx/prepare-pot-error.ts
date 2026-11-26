/**
 * Purpose: the error a pot's preparation throws when the SDK built bytes its own summary does not trust (Sprint 49's
 *          privacy review, L1; QUESTION-FORMATS-SPEC 1.0.5 section 14). The summary's lines name the signer, the pot and the
 *          token accounts, so they stay in `detail`, which no page shows and no error reporter forwards; `message`, the one
 *          field a log or a boundary prints by habit, is the same short line for every pot move.
 * Version: 0.1.0
 * Sprint:  50 (lane qw)
 */

/** A pot preparation whose own bytes its summary refuses: a bug in the client, never a user's mistake. */
export class PotPreparationError extends Error {
  override readonly name = "PotPreparationError";
  /** The summary's lines, with addresses. Never shown to a person, never sent to a reporter. */
  readonly detail: string;

  constructor(what: "opening" | "join", detail: string) {
    super(`the SDK built a pot ${what} its summary does not trust: nothing was signed`);
    this.detail = detail;
  }
}

/**
 * Purpose: the error a program gives an instruction that was passed fewer accounts than it reads (`NotEnoughAccountKeys`, a
 *          ProgramError with no code of the program's own, as the pot's other missing-account paths are told). The SDK's mirrors of a
 *          race's birth and join throw it for a live price account that was not passed at all, where a wrong account is still
 *          `MetricAccountMismatch`: the two are different failures in the program (Sprint 51's fix round, diff audit L2).
 * Version: 0.1.0
 * Sprint:  51 (lane qw, the fix round)
 */
export class NotEnoughAccountKeys extends Error {
  constructor() {
    super(
      "NotEnoughAccountKeys: the instruction was passed fewer accounts than it reads (the program's error has no code)",
    );
    this.name = "NotEnoughAccountKeys";
  }
}

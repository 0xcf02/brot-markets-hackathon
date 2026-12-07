/**
 * Purpose: rule 3's error codes, 6403 to 6408 (Sprint 57; programs/brot-markets/src/error.rs, compiled into every build): a role key never
 *          joins or buys, one code per key class (the admin, the pending admin, a team key, the credits authority, the house opener, the
 *          voucher authority); and 6411 (Sprint 58, the team-act lock): a team key that holds an entry in a campaign does not confirm, void
 *          or contest it. ./codes.ts appends them last, as error.rs does; tests/sdk/contract-source.test.ts and tests/brot/idl.test.ts
 *          compare the whole map with error.rs and the IDL. 6409 and 6410 stay unused; the next code is 6412.
 * Version: 0.2.0 (Sprint 58: 6411; 0.1.0, Sprint 57: 6403 to 6408)
 * Sprint:  57 (lane qp); 58 (lane qp)
 */
export const CODES_ROLES = {
  AdminCannotJoin: 6403,
  PendingAdminCannotJoin: 6404,
  TeamKeyCannotJoin: 6405,
  CreditsAuthorityCannotJoin: 6406,
  HouseOpenerCannotJoin: 6407,
  VoucherAuthorityCannotJoin: 6408,
  TeamKeyHoldsEntry: 6411,
} as const;

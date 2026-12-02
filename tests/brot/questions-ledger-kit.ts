/**
 * Purpose: what the LiteSVM tests of R3 share (QUESTION-FORMATS-SPEC 1.0.8 sections 3.4, 4.4, 5.3, 7.8 and 8.3; questions 107, 108, 112
 *          and 121, Sprint 55): the four rule hashes in their allowlist slots, `admin_set_ledger` (79) and `ledger_post` (62) from their
 *          arguments, a world with a poster set, the house's R3 question opened with `LedgerRules` and its programs after the listed
 *          slots, the deadline's Clock record, and a post from the Cake's own range.
 * Version: 0.1.0
 * Sprint:  55 (R3, Brot's count of the ledger)
 */
import { address, generateKeyPairSigner, type Address, type TransactionSigner } from "@solana/kit";

import { data, eventSlots, ix, ro, rw, signer } from "./instructions";
import { encode } from "./layouts";
import * as P from "./program";
import { cakeRecordIx, laterSlot, later, openCake } from "./questions-cake-flow";
import { Format, onGrid, Source, SYSTEM_PROGRAM, cakeWorld, type CakeAsk } from "./questions-cake-kit";
import { readCake } from "./questions-cake-read";
import { expectOk, now, send } from "./setup";
import { LEDGER_POST_ARGS, LEDGER_RULES_ARGS } from "./structs-questions-args";
import type { UsdcWorld } from "./usdc-support";

/** The allowlist's slots (`LedgerRules.rule_allowlist`, positional) and the four hashes of the service's README at this commit. */
export const RULE = { burnedFees: 0, byProgram: 1, lead: 2, transactions: 3 } as const;
const hex = (h: string) => Uint8Array.from(Buffer.from(h, "hex"));
export const HASHES = [
  hex("7a5fde11621a4fa23efa0a23cb731a4ff10e5fc2774c6ffa15a2229fde27b792"),
  hex("fcbb1213ab41e9b07a79cbeb0463491d49d539f9cc6982d32c89f50fccfc1fc5"),
  hex("fb1366391953761b3fee8579ba1416480b60978d26b05bd5f53290821d24679a"),
  hex("4a960bc742d39bf6d5716d6e893a8a28de123b19518e0d15957254d2697adf2d"),
] as const;
export const DATA_HASH = hex("11".repeat(32));
export const WEEK = 7n * 86_400n;

/** `admin_set_ledger` (79): the admin pays the first call's rent. */
export async function adminSetLedgerIx(
  admin: TransactionSigner,
  poster: Address,
  hashes: readonly Uint8Array[] = HASHES,
) {
  const rules = hashes.map((hash) => ({ hash }));
  while (rules.length < 4) rules.push({ hash: new Uint8Array(32) });
  const args = encode(LEDGER_RULES_ARGS, { ledger_poster: poster, rule_allowlist: rules });
  const accounts = [signer(admin, true), ro(await P.configPda()), rw(await P.ledgerRulesPda()), ro(SYSTEM_PROGRAM)];
  return ix([...accounts, ...eventSlots()], data(79, args));
}

export type Post = {
  rule_hash?: Uint8Array;
  from_slot?: bigint;
  to_slot?: bigint;
  totals?: [bigint, bigint];
  crossed?: boolean;
  crossing_slot?: bigint;
  crossing_time?: bigint;
  data_hash?: Uint8Array;
};

/** `ledger_post` (62): the arguments as a test names them over the Cake's own range, which `rangeOf` reads. */
export async function ledgerPostIx(poster: TransactionSigner, cake: Address, owner: Address, a: Required<Post>) {
  const args = encode(LEDGER_POST_ARGS, { ...a, totals: [...a.totals] });
  const accounts = [signer(poster), ro(await P.ledgerRulesPda()), rw(cake), rw(owner)];
  return ix([...accounts, ...eventSlots()], data(62, args));
}

/** The Cake's range, its rule and its Clock record, read from the Cake itself. */
export function rangeOf(w: UsdcWorld, cake: Address) {
  const c = readCake(w, cake);
  return {
    rule_hash: Uint8Array.from(c.content.rule_hash as Uint8Array),
    from_slot: c.created_slot as bigint,
    to_slot: c.records[0].measure_slot as bigint,
    clockTime: c.records[0].event_at as bigint,
    createdAt: c.created_at as bigint,
  };
}

/** A post over the Cake's own range: `totals`, no crossing, the data hash, the fields a test overrides on top. */
export function postOf(w: UsdcWorld, cake: Address, totals: [bigint, bigint], over: Post = {}): Required<Post> {
  const r = rangeOf(w, cake);
  return {
    rule_hash: r.rule_hash,
    from_slot: r.from_slot,
    to_slot: r.to_slot,
    totals,
    crossed: false,
    crossing_slot: 0n,
    crossing_time: 0n,
    data_hash: DATA_HASH,
    ...over,
  };
}

/** A world with kind 19 on, the poster named and the allowlist set; the poster is a key of its own. */
export async function ledgerWorld(o: { sources?: number } = {}) {
  const w = await cakeWorld({ public: false, ...o });
  const poster = await generateKeyPairSigner();
  expectOk(await send(w, [await adminSetLedgerIx(w.admin, poster.address)]));
  return { w, poster };
}

/** The four questions as asks. `programs` are the addresses the subjects name, in the Cake's own order. */
export function ask(
  question: 107 | 108 | 112 | 121,
  w: UsdcWorld,
  programs: Address[],
  over: Partial<CakeAsk> = {},
): CakeAsk {
  const deadlineAt = onGrid(now(w.client) + WEEK);
  const by = (rule: number, source = Source.Ledger) => ({ source, field: rule });
  switch (question) {
    case 107:
      return {
        format: Format.Duel,
        subjects: [
          { ...by(RULE.byProgram), group: 0, pool: programs[0] },
          { ...by(RULE.byProgram), group: 1, pool: programs[1] },
        ],
        minGap: 10n,
        deadlineAt,
        ruleHash: HASHES[RULE.byProgram],
        ...over,
      };
    case 108:
      return {
        format: Format.OverUnder,
        subjects: [{ ...by(RULE.lead), pool: programs[0] }],
        minGap: 1n,
        deadlineAt,
        ruleHash: HASHES[RULE.lead],
        ...over,
      };
    case 112:
      return {
        format: Format.OverUnder,
        subjects: [by(RULE.burnedFees)],
        line: 1_000_000n,
        deadlineAt,
        ruleHash: HASHES[RULE.burnedFees],
        ...over,
      };
    default:
      return {
        format: Format.OverUnder,
        subjects: [by(RULE.transactions)],
        line: 5_000n,
        deadlineAt,
        ruleHash: HASHES[RULE.transactions],
        ...over,
      };
  }
}

/** The house opens the question with `LedgerRules` first in the tail; the programs follow in the subjects. */
export async function openLedger(w: UsdcWorld, a: CakeAsk, o: Parameters<typeof openCake>[3] = {}) {
  const tail = [await P.ledgerRulesPda()];
  return openCake(w, { ...a, tail }, "house", o);
}

/** The clock `secs` past the deadline, then the deadline's Clock record of every subject. */
export async function recordClock(w: UsdcWorld, a: CakeAsk, cake: Address, owner: Address, secs = 10n) {
  later(w, a.deadlineAt + secs - now(w.client));
  const mask = (1 << a.subjects.length) - 1;
  const sent = await send(w, [cakeRecordIx(cake, owner, 1, mask, [])]);
  laterSlot(w);
  return sent;
}

export { address };

/**
 * Purpose: the answers of a pot's four routes (QUESTION-FORMATS-SPEC 1.0.5 sections 7.2 to 7.9 and 9; Sprint 50, lane qs
 *          [PROP]), types only, on ./pot-shapes.ts's names and summary: the pot (`PotAnswer`), a wallet's rows
 *          (`PotWalletRow`) and one shared win (`PotWin`). Each has one example below, the pot's a house demonstration of
 *          question 63 (four prices and "none"), closed.
 *
 *          `GET /api/v1/pots/<pot>`:
 *            { "as_of_slot": "950", "chain_time": "1800000950", "pot": "<pot>", "opening": 1, "cake": "<its Cake>",
 *              "complete": true, "house_demo": true, "origin": "House", "tier": "None", "currency": "Sol",
 *              "creator": "<opener>", "opens_at": "1800000000", "entries_close_at": "1800500000",
 *              "deadline_at": "1800600000", "phase": "closed", "cancelled": false, "void_reason": null,
 *              "settle_mode": "Split", "winners": [1], "wallets": 2, "prize_lamports": "0",
 *              "resolved_at": "1800600120", "closed_at": "1800601000", "closed_slot": "960",
 *              "names": { "format": "MultipleChoice", "answer_count": 5, "deadline_at": "1800600000",
 *                "subjects": [{ "source": "PythPrice", "field": 0, "key": "<feed hex>", "group": 0 }, "..."],
 *                "order_desc": false, "unit": null, "exponent": -8, "epochs": null,
 *                "answers": [{ "index": 0, "kind": "subject", "subject": 0, "low": null, "high": null }, "...",
 *                            { "index": 4, "kind": "none", "subject": null, "low": null, "high": null }] },
 *              "pools": ["1000000000", "2000000000", "0", "0", "0"],
 *              "answer_books": [{ "answer": 0, "pool": "1000000000", "late": "0", "turbo": "0", "late_turbo": "0",
 *                 "weighted": "1000000000", "wallets": 1, "joins": 1 }, "..."],
 *              "records": [{ "subject": 0, "baseline": { "value": "10000000000", "slot": "100", "time": "1800000010",
 *                 "exponent": -8, "stale": false, "exponent_changed": false, "final": true }, "measure": { "...": "" } }],
 *              "result": { "state": "Resolved", "winners": [1], "void_reason": null, "resolved_at": "1800600120",
 *                 "resolved_slot": "900" },
 *              "snapshot": { "mode": "Split", "early_right": "2000000000", "early_wrong": "1000000000",
 *                 "weighted_right": "2000000000", "fee": "100000000", "share": "10000000",
 *                 "distributable": "2890000000", "turbo_fee": "0", "turbo_distributable": "0", "backstop": false },
 *              "settled": { "entries": 2, "paid": "2890000000", "turbo_paid": "0", "voucher_to_fee": "0",
 *                 "one_sided_fees": "0", "fee_collected": "100000000", "turbo_fee_collected": "0",
 *                 "opening_fee_kept": "0", "house_share": "10000000", "creator_share": "10000000",
 *                 "prizes": [], "closed": { "payer": "<payer>", "pot_rent": "11581440", "cake_rent": "15144960",
 *                 "dust": "0" } } }
 *
 *          `GET /api/v1/wallets/<wallet>/pot-entries`, one row:
 *            { "pot": "<pot>", "opening": 1, "phase": "closed", "cancelled": false, "settle_mode": "Split",
 *              "void_reason": null, "winners": [1], "house_demo": false, "currency": "Sol",
 *              "answers": [{ "answer": 1, "amount": "2000000000", "turbo": "0", "joins": 2, "paid": "2890000000",
 *                 "turbo_paid": "0", "net": "890000000" }],
 *              "put_in": "2000000000", "received": "2890000000", "net": "890000000", "settled": true,
 *              "first_slot": "11", "last_slot": "12", "names": { "...": "as above" } }
 *
 *          `GET /api/v1/pot-wins/<signature>.<instruction>.<inner>`:
 *            { "as_of_slot": "950", "chain_time": "1800000950", "key": "<signature>.0.1", "answer": 1,
 *              "put": { "amount": "2000000000", "turbo": "0", "voucher": "0" },
 *              "back": { "amount": "2890000000", "turbo": "0" }, "settled_at": "1800600200", "pot": { "...": "a summary" } }
 */
import type { PotNames, PotPhase, PotSummary } from "./pot-shapes";
import type { PotFormatView } from "./pot-shapes-formats";

/** One answer's books. */
export type PotAnswerBooks = {
  answer: number;
  pool: string;
  late: string;
  turbo: string;
  late_turbo: string;
  weighted: string;
  wallets: number;
  joins: number;
};

export type PotRecorded = {
  value: string;
  slot: string;
  time: string;
  exponent: number;
  /** `null` when the indexer cannot tell: the subject's source is known only when the kept opening verified. */
  stale: boolean | null;
  /** `null` when it cannot tell: a measure with no baseline (a level question's) is not compared with the exponent written at birth. */
  exponent_changed: boolean | null;
  final: boolean;
};

/** `GET /api/v1/pots/:address`. */
export type PotAnswer = PotSummary & {
  as_of_slot: string;
  chain_time: string | null;
  /** Sprint 51, additive: what a race, a period, a count or a ranking adds (./pot-shapes-formats.ts); null on the rest. */
  view?: PotFormatView | null;
  answer_books: PotAnswerBooks[];
  records: { subject: number; baseline: PotRecorded | null; measure: PotRecorded | null }[];
  result: {
    state: string;
    winners: number[];
    void_reason: string | null;
    resolved_at: string;
    resolved_slot: string;
  } | null;
  snapshot: {
    mode: string;
    early_right: string;
    early_wrong: string;
    weighted_right: string;
    fee: string;
    share: string;
    distributable: string;
    turbo_fee: string;
    turbo_distributable: string;
    backstop: boolean;
  } | null;
  settled: {
    entries: number;
    paid: string;
    turbo_paid: string;
    voucher_to_fee: string;
    one_sided_fees: string;
    fee_collected: string | null;
    turbo_fee_collected: string | null;
    opening_fee_kept: string | null;
    house_share: string | null;
    creator_share: string | null;
    prizes: { sponsor: string | null; recipient: string; amount: string; brot_part: string; returned: boolean }[];
    closed: { payer: string; pot_rent: string; cake_rent: string; dust: string } | null;
  };
};

/** One wallet's money on one answer of a pot. */
export type PotWalletAnswer = {
  answer: number;
  amount: string;
  turbo: string;
  joins: number;
  /** What its settlement paid, `null` until it settles. */
  paid: string | null;
  turbo_paid: string | null;
  /** Paid plus Turbo paid minus its own money on this answer, signed; `null` until it settles or while the opening is incomplete. */
  net: string | null;
  /** Of `amount`, the part a voucher funded (not the wallet's own money: `put_in` leaves it out). */
  voucher: string;
  /** Its settlement's key, `<signature>.<instruction>.<inner>`, what `/api/v1/pot-wins/` is named by; `null` until it settles. */
  settlement: string | null;
};

/** `GET /api/v1/wallets/:address/pot-entries`, one row. */
export type PotWalletRow = {
  pot: string;
  opening: number;
  phase: PotPhase;
  cancelled: boolean;
  settle_mode: string | null;
  void_reason: string | null;
  winners: number[] | null;
  house_demo: boolean | null;
  currency: string;
  /** Every event of this opening is stored: while it is not, `net` is `null` and no win is shared. */
  complete: boolean;
  answers: PotWalletAnswer[];
  /** Over all its answers: its own money (a voucher-funded stake is not), what reached it and the difference. */
  put_in: string;
  received: string;
  net: string | null;
  /** Every one of its entries is settled. */
  settled: boolean;
  first_slot: string;
  last_slot: string;
  names: PotNames | null;
};

/** `GET /api/v1/pot-wins/:key`. */
export type PotWin = {
  as_of_slot: string;
  chain_time: string | null;
  key: string;
  answer: number;
  put: { amount: string; turbo: string; voucher: string };
  back: { amount: string; turbo: string };
  settled_at: string | null;
  pot: PotSummary;
};

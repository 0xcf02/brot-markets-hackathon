/**
 * Purpose: a wallet's pot entries and one shared pot win as read routes (`/api/v1/wallets/:address/pot-entries` and
 *          `/api/v1/pot-wins/:key`; QUESTION-FORMATS-SPEC 1.0.5 sections 7.6, 7.7 and 9; Sprint 50, lane qs [PROP: shapes in
 *          ./pot-shapes-detail.ts]), read only from the `pots` and `pot_entries` tables. A wallet's rows are one per pot
 *          opening it entered, newest first by its first entry there, paged in SQL by the cursor `wallet-pages.ts` gives
 *          its own (the entry's `<slot>:<signature>:<instruction>:<inner>`), reading only the summary columns of the pots
 *          and a page's own entries: each answer it entered with its money (a voucher-funded part apart, `voucher`), what
 *          its settlement paid, its net result and the key of that settlement (`settlement`, what `/pot-wins/` is named by);
 *          over all its answers what it put in (its own money, a voucher-funded stake not), what reached it and the
 *          difference once every entry is settled and the opening is `complete` (a row says whether it is: with a join
 *          missing, the money put in is short and a net loss could read as a win, so `net` is then `null`). One bad
 *          stored row is one `null` item, never a failed page. A shared win is named by the settlement of one entry
 *          (`<signature>.<instruction>.<inner>`, its `PotEntrySettled`): it answers only when that entry is on a winning
 *          answer and was paid, the wallet's settlements in that opening paid it more than its own money (the Victory
 *          Screen's rule, a voucher-funded part not its money, as the wallet row counts it), the opening is closed and
 *          `complete`, and the indexer knows it is no house demonstration (`house_demo` false: a demonstration, and one it
 *          cannot tell, is a 404, section 7.9). The opening is the one the settlement belongs to, found by the key, never
 *          by a slot. The answer never names the wallet, and no route serves a wallet's Crumbs, a USD value or a ranking
 *          point (section 7.6: "nothing shows a wallet's Crumbs to anyone else").
 * Version: 0.2.0 (the fix round: paged in SQL, the settlement key, `complete`, `voucher`, a win by its key and its answer)
 * Sprint:  50 (lane qs: the pot)
 */
import type { Store } from "../db/store";
import { hasPots, safe, summaryColumns, summaryOf, type PotRow } from "./pots";
import type { PotWalletRow, PotWin } from "./pot-shapes-detail";
import { freshness } from "./queries";
import { Refusal } from "./refusal";
import { cursorText, type WalletPage } from "./wallet-pages";

type EntryRow = {
  answer: number;
  amount: string;
  turbo: string;
  voucher: string;
  joins: number;
  last_slot: number;
  settled: number;
  paid: string | null;
  turbo_paid: string | null;
  settlement: string | null;
};
type Head = {
  pot: string;
  opening: number;
  first_slot: number;
  first_signature: string;
  first_ix: number;
  first_inner: number;
};

const ENTRY_COLUMNS = "answer, amount, turbo, voucher, joins, last_slot, settled, paid, turbo_paid, settlement";
const big = (n: string | null) => BigInt(n ?? "0");
/** The wallet's own money on an entry: its stake less a voucher-funded part, and every Turbo. */
const own = (e: Pick<EntryRow, "amount" | "voucher" | "turbo">) => big(e.amount) - big(e.voucher) + big(e.turbo);
const received = (e: Pick<EntryRow, "paid" | "turbo_paid">) => big(e.paid) + big(e.turbo_paid);

/** An answer's net result: what reached the wallet less its own money; `null` until the entry is settled. */
const ownNet = (e: EntryRow): string | null => (e.settled === 1 ? (received(e) - own(e)).toString() : null);

/** One wallet row from its head, its entries and its pot's summary. */
function rowOf(store: Store, wallet: string, h: Head): PotWalletRow {
  const entries = store.db
    .query(`SELECT ${ENTRY_COLUMNS} FROM pot_entries WHERE baker = ? AND pot = ? AND opening = ? ORDER BY answer`)
    .all(wallet, h.pot, h.opening) as EntryRow[];
  const pot = store.db
    .query(`SELECT ${summaryColumns(store.db)} FROM pots WHERE pot = ? AND opening = ?`)
    .get(h.pot, h.opening) as PotRow;
  const s = summaryOf(pot);
  const putIn = entries.reduce((n, e) => n + own(e), 0n);
  const back = entries.reduce((n, e) => n + received(e), 0n);
  const settled = entries.every((e) => e.settled === 1);
  const answers = entries.map((e) => ({
    ...{ answer: e.answer, amount: e.amount, turbo: e.turbo, joins: e.joins, voucher: e.voucher },
    ...{ paid: e.paid, turbo_paid: e.turbo_paid, net: s.complete ? ownNet(e) : null, settlement: e.settlement },
  }));
  return {
    ...{ pot: s.pot, opening: s.opening, phase: s.phase, cancelled: s.cancelled, settle_mode: s.settle_mode },
    ...{ void_reason: s.void_reason, winners: s.winners, house_demo: s.house_demo, currency: s.currency },
    ...{ complete: s.complete, answers, put_in: putIn.toString(), received: back.toString() },
    net: settled && s.complete ? (back - putIn).toString() : null,
    ...{ settled, first_slot: String(h.first_slot), last_slot: String(Math.max(...entries.map((e) => e.last_slot))) },
    names: s.names,
  };
}

/** One page of the wallet's pot rows, newest first, and the cursor of the page before it. */
export function walletPotsPage(store: Store, wallet: string, page: WalletPage) {
  if (!hasPots(store.db)) return { items: [] as (PotWalletRow | null)[], next_before: null };
  const before = page.before;
  const heads = store.db
    .query(
      `SELECT pot, opening, first_slot, first_signature, first_ix, first_inner FROM (
         SELECT pot, opening, first_slot, first_signature, first_ix, first_inner,
           ROW_NUMBER() OVER (PARTITION BY pot, opening
             ORDER BY first_slot, first_signature, first_ix, first_inner) AS rn
         FROM pot_entries WHERE baker = ?)
       WHERE rn = 1 ${before ? "AND (first_slot, first_signature, first_ix, first_inner) < (?, ?, ?, ?)" : ""}
       ORDER BY first_slot DESC, first_signature DESC, first_ix DESC, first_inner DESC LIMIT ?`,
    )
    .all(
      ...[wallet, ...(before ? [before.slot, before.signature, before.ix, before.inner] : []), page.limit + 1],
    ) as Head[];
  const kept = heads.slice(0, page.limit);
  const last = kept[kept.length - 1];
  return {
    items: kept.map((h) => safe(() => rowOf(store, wallet, h))),
    next_before:
      heads.length > page.limit && last
        ? cursorText({
            slot: last.first_slot,
            signature: last.first_signature,
            ix: last.first_ix,
            inner: last.first_inner,
          })
        : null,
  };
}

const KEY = /^([1-9A-HJ-NP-Za-km-z]{64,88})\.(\d{1,3})\.(\d{1,3})$/;

/** `GET /api/v1/pot-wins/:key`; a 404 unless the settlement is a win of a closed, complete pot that is no demonstration. */
export function potWinAnswer(store: Store, key: string): PotWin {
  if (!KEY.test(key))
    throw new Refusal(400, "bad_parameter", "A win is named <signature>.<instruction>.<inner instruction>");
  const notFound = () => new Refusal(404, "not_found", "No shared win at this key");
  if (!hasPots(store.db)) throw notFound();
  const entry = store.db
    .query(`SELECT pot, opening, baker, answer, paid, turbo_paid FROM pot_entries WHERE settlement = ?`)
    .get(key) as {
    pot: string;
    opening: number;
    baker: string;
    answer: number;
    paid: string | null;
    turbo_paid: string | null;
  } | null;
  if (entry === null) throw notFound();
  const opened = store.db
    .query(`SELECT ${summaryColumns(store.db)} FROM pots WHERE pot = ? AND opening = ?`)
    .get(entry.pot, entry.opening) as PotRow | null;
  if (opened === null || opened.phase !== "closed" || opened.house_demo !== 0 || opened.complete !== 1)
    throw notFound();
  // The settlement must be of an answer that won and paid: a hedger's losing entry is no win, whatever the wallet's net.
  const winners = opened.winners === null ? [] : (JSON.parse(opened.winners) as number[]);
  if (!winners.includes(entry.answer) || received(entry) === 0n) throw notFound();
  const mine = store.db
    .query(`SELECT ${ENTRY_COLUMNS} FROM pot_entries WHERE pot = ? AND opening = ? AND baker = ?`)
    .all(entry.pot, entry.opening, entry.baker) as EntryRow[];
  const sum = (pick: (e: EntryRow) => bigint) => mine.reduce((n, e) => n + pick(e), 0n);
  const put = {
    amount: sum((e) => big(e.amount) - big(e.voucher)),
    turbo: sum((e) => big(e.turbo)),
    voucher: sum((e) => big(e.voucher)),
  };
  const back = { amount: sum((e) => big(e.paid)), turbo: sum((e) => big(e.turbo_paid)) };
  if (put.amount + put.turbo === 0n || back.amount + back.turbo <= put.amount + put.turbo) throw notFound();
  const time = store.db
    .query("SELECT block_time FROM events WHERE signature = ? AND ix_index = ? AND inner_index = ?")
    .get(key.split(".")[0]!, Number(key.split(".")[1]), Number(key.split(".")[2])) as {
    block_time: number | null;
  } | null;
  return {
    ...freshness(store),
    ...{ key, answer: entry.answer },
    put: { amount: String(put.amount), turbo: String(put.turbo), voucher: String(put.voucher) },
    back: { amount: String(back.amount), turbo: String(back.turbo) },
    settled_at: time?.block_time == null ? null : String(time.block_time),
    pot: summaryOf(opened),
  };
}

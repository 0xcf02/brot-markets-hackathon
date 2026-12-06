/**
 * Purpose: the keeper's alerts. Each alert is one JSON line on the journal, de-duplicated per (kind, key) within a
 *          window, so a stuck condition does not flood the log. Email is not wired: the provider is a founder
 *          decision (D4), so today the only transport is the journal, and every line says so. Detail values are
 *          the caller's to choose; a detail key that names a secret, a token or a URL is refused by name, never echoed.
 *          The line's own fields (ts, event, kind, key, transports) always win: a detail key with one of those names
 *          is written as `detail_<name>` instead, so a caller can never relabel an alert, and nothing is lost.
 * Version: 0.3.11 (Sprint 51: `race_scan_behind`, `crossing_missed`; 0.3.10, Sprint 50's fix round: `pot_read_failed`; 0.3.9, Sprint 50: `pot_step_spent`, a pot's step with its tries spent; 0.3.8, Sprint 47: the Cake duties' four kinds; 0.3.7, Sprint 46: `unknown_event`, an event the build does
 *          not know, skipped; 0.3.6, USDC on devnet,
 *          2026-11-11: `payout_held`, a USDC payout waiting for its recipient's missing ATA,
 *          red team RT-2; `ledger_usdc_held`, a ledger statement that held a USDC item rather than pay units as
 *          lamports, RT-1, raised by the statement command through this alerter;
 *          0.3.5, Sprint 37: `escrow_rent_low`, the fee vault's SOL above its minimum below the escrows' rent floor;
 *          0.3.4, Sprint 31: `house_open_failed`, a house opening refused or failed; `ledger_price_stale`, the ledger
 *          service's price recorder without a new row, and `ledger_records_broken`, a record log whose chain or
 *          published head does not hold at a backup, which the ledger raises through this alerter; 0.3.1, Sprint 16:
 *          `settle_invariant`, a settlement refused for a money invariant)
 * Sprint:  07 (standby keeper and watchdog); 16 (lane L16P); 31 (keeper v5); 37 (lane s37a); 46 (lane qs); 47 (lane qs)
 */

/** Each kind has its runbook in deploy/vps/runbooks/, the kind's name with dashes (tests/runbooks.test.ts checks). */
export const ALERT_KINDS = [
  "primary_down",
  "standby_took_over",
  "keeper_sol_low",
  "met_late_no",
  "second_read_mismatch",
  "second_read_unchecked",
  "campaign_idle",
  "open_campaigns_high",
  "openings_per_hour_high",
  "team_key_opening",
  "exposure_high",
  "reserved_credit_old",
  "sol_usd_stale",
  "pyth_program_changed",
  "contest_opened",
  "contest_reread_differs",
  "contest_stage2_ending",
  "sealed_fee_open",
  "settle_invariant",
  "house_open_failed",
  "escrow_rent_low",
  "payout_held",
  "ledger_usdc_held",
  "ledger_price_stale",
  "ledger_records_broken",
  "restart_requested",
  "restart_failed",
  // Sprint 46 (lane qs): an event the build does not know, skipped by the keeper (event-watch.ts) and the read API.
  "unknown_event",
  // Sprint 57 (A4): a mainnet-configured service read an event its build lacks (the program is ahead); the event is kept.
  "event_ahead_of_build",
  // Sprint 46's fix round: a known event or account with an enum value no variant names, never guessed (the read
  // API, the keeper's watch); a Clock duty that cannot keep its moment (its pace unreadable, a Clock that does not
  // move, its read budget spent); P-1c's wait reaching its bound (feed-wait.ts).
  "undecodable_event",
  "clock_duty_degraded",
  "feed_wait_ended",
  // Sprint 47 (lane qs): kind 19's Cake duties (cake-duty.ts): a record still missing as its grace ends, a Cake a day
  // before its 30-day backstop, a feed Pyth's service refuses (or no service key), a pool update the program refuses.
  "cake_grace_ending",
  "cake_backstop_near",
  "cake_feed_unfetchable",
  "cake_pool_update_failed",
  // Sprint 50 (lane qs): a step of a pot's settlement the program keeps refusing, its tries spent (pot-duty.ts).
  "pot_step_spent",
  // Sprint 50 (fix round): the discovery of pots, or one pot's read, keeps failing (pot-chain.ts, pot-duty.ts).
  "pot_read_failed",
  // Sprint 51 (lane qs): a race's touch scan that lags, or cannot finish before its book closes, or a found touch not
  // recorded (race-duty.ts); and a Clock crossing the keeper could not record in its window (crossing-duty.ts).
  "race_scan_behind",
  "crossing_missed",
  // Sprint 52 (lane qs): the cluster's Clock stayed behind this machine's while a race's book was open (clock-skew.ts).
  "clock_skew",
  // Sprint 52 (lane qs): a typed guess's radius passes: more than one, the bound reached, a claim unread (guess-alerts.ts), and a pot whose
  // radius is still unconfirmed hours after its question became final, or near the 30-day backstop.
  "guess_pass",
  "guess_unconfirmed",
] as const;

export type AlertKind = (typeof ALERT_KINDS)[number];

export type AlertDetail = Record<string, string | number | boolean | null>;

export type Alerter = {
  alert(kind: AlertKind, key: string, detail: AlertDetail): boolean;
};

/** The channels an alert reaches. Email waits for the provider decision (D4); nothing else is wired. */
export const TRANSPORTS: readonly string[] = ["journal"];

const DEFAULT_DEDUPE_MS = 15 * 60_000;
const SECRET_LIKE = /secret|token|password|keypair|private|api.?key|url|query/i;
/** The line's own fields: a detail key with one of these names is renamed, never allowed to overwrite it. */
const OWN_FIELDS = new Set(["ts", "event", "kind", "key", "transports"]);

const renamed = (detail: AlertDetail): AlertDetail =>
  Object.fromEntries(
    Object.entries(detail).map(([name, value]) => [OWN_FIELDS.has(name) ? `detail_${name}` : name, value]),
  );

export function createAlerter(
  options: { now?: () => number; emit?: (line: string) => void; dedupeMs?: number } = {},
): Alerter {
  const now = options.now ?? Date.now;
  const emit = options.emit ?? ((line: string) => console.log(line));
  const dedupeMs = options.dedupeMs ?? DEFAULT_DEDUPE_MS;
  const lastEmitted = new Map<string, number>();

  return {
    alert(kind, key, detail) {
      for (const name of Object.keys(detail)) {
        if (SECRET_LIKE.test(name)) throw new Error(`alert detail "${name}" looks like a secret and is refused`);
      }
      const id = `${kind}|${key}`;
      const at = now();
      const previous = lastEmitted.get(id);
      if (previous !== undefined && at - previous < dedupeMs) return false;
      lastEmitted.set(id, at);
      emit(
        JSON.stringify({
          ...renamed(detail),
          ts: new Date(at).toISOString(),
          event: "alert",
          kind,
          key,
          transports: TRANSPORTS.join(","),
        }),
      );
      return true;
    },
  };
}

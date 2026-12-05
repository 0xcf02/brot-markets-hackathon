/**
 * Purpose: the API's three background loops, moved out of main.ts unchanged (Sprint 53, lane qs, so main.ts stays under
 *          200 lines): the campaign snapshot (never waits for the history), the history and the hide list for the
 *          leaderboard (after each snapshot, the chain only when the gate says so) and the display price. Each loop
 *          logs one JSON line per turn, never the RPC URL, a key or a wallet. `startLoops` starts the three, none awaited.
 * Version: 0.1.0
 * Sprint:  08 (indexer and API); 13; 31; 51; RPC credit cut, 2026-11-18; 53 (the split)
 */
import type { ApiConfig } from "./config";
import type { Hidden } from "./hidden";
import type { History } from "./history";
import type { createTicks, HistoryGate } from "./history-gate";
import type { Names } from "./names";
import type { PotOpenings } from "./pot-openings";
import type { Price } from "./price";
import type { Store } from "./store";
import type { TeamLabels } from "./team-labels";

export type Loops = {
  config: Pick<ApiConfig, "refreshMs" | "priceRefreshMs">;
  store: Store;
  labels: TeamLabels;
  potOpenings: PotOpenings;
  history: History;
  historyGate: HistoryGate;
  ticks: ReturnType<typeof createTicks>;
  hidden: Hidden;
  names: Names;
  price: Price;
};

export const log = (fields: Record<string, unknown>) =>
  console.log(JSON.stringify({ ts: new Date().toISOString(), ...fields }));

/** Starts the snapshot, history and price loops; none is awaited. */
export function startLoops(l: Loops) {
  const { config, store, labels, potOpenings, history, historyGate, ticks, hidden, names, price } = l;
  const pause = () => new Promise((done) => setTimeout(done, config.refreshMs));
  /** The campaign snapshot, which the site's lists and entry panel depend on: never waits for the history. */
  async function snapshotLoop() {
    for (;;) {
      await store.refresh();
      ticks.fire(); // the history loop's turn, never awaited
      await labels.refresh();
      await potOpenings.refresh();
      const snap = store.current();
      log({
        event: store.lastError() ? "refresh-error" : "refresh",
        error: store.lastError(),
        campaigns: snap?.rows.length ?? null,
        asOfSlot: snap ? snap.asOfSlot.toString() : null,
        labelsError: labels.lastError(),
        potOpeningsError: potOpenings.lastError(),
      });
      await pause();
    }
  }

  /** The program's history and the hide list, for the leaderboard only, after each snapshot (or every four refresh
   * periods if none comes); the chain only when the gate says so. A failed read keeps what was read; only the error's
   * name is logged (a message can carry the RPC URL), and never a wallet. */
  async function historyLoop() {
    for (;;) {
      hidden.refresh();
      names.refresh();
      if (historyGate.due(history)) {
        const error = await history.refresh().then(
          () => null,
          (caught: unknown) => (caught instanceof Error ? caught.name : "Error"),
        );
        historyGate.ran();
        log({
          event: error ? "history-error" : "history",
          error,
          events: history.events().length,
          complete: history.complete(),
          skipped: history.skipped(),
          hidden: hidden.current().size,
          hiddenError: hidden.lastError(),
        });
      }
      await ticks.next(config.refreshMs * 4);
    }
  }

  /** The display price, every API_PRICE_REFRESH_MS: its source and a named error. */
  async function priceLoop() {
    for (;;) {
      await price.refresh();
      log({
        event: price.lastError() ? "price-error" : "price",
        source: price.current()?.source ?? null,
        error: price.lastError(),
      });
      await new Promise((done) => setTimeout(done, config.priceRefreshMs));
    }
  }

  void snapshotLoop();
  void historyLoop();
  void priceLoop();
}

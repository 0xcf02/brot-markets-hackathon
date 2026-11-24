/**
 * Purpose: one cycle's stake-pool tasks of one open kind 19 Cake (QUESTION-FORMATS-SPEC 1.0.3 sections 3.4 and 6.3;
 *          cake-duty.ts calls it): in an epoch from E0 − 1 to E1, each pool not yet seen updated in it is read (the
 *          Cake's pools in one batched read), remembered once updated, and updated by the keeper once the epoch's
 *          wait has passed with nobody's update (cake-pool.ts); then each pool record due in E0 or E1 whose pool was
 *          updated is recorded. A refused update alerts once (`cake_pool_update_failed`); every failure backs off
 *          inside its budget (cake-memory.ts).
 * Version: 0.1.0
 * Sprint:  47 (lane qs: the Cake and kind 19)
 */
import type { Address } from "@solana/kit";
import type { Cake } from "@brot/sdk/read";

import type { CakeTask } from "./cake-duty";
import { lastUpdateOf, recordPool, updateDue, updatePool } from "./cake-pool";
import { isPoolSource, poolEpochs, poolsOf } from "./cake-rules";
import { fetchMany } from "./chain";

const text = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The pools of `cake` not yet seen updated in `epoch` whose task may run now. */
function poolsToRead(t: CakeTask, cake: Cake, epoch: bigint): string[] {
  return poolsOf(cake).filter(
    (p) => !t.deps.memory.poolUpdatedIn(p, epoch) && t.deps.memory.mayTry(`pool:${p}:${epoch}`, t.nowMs),
  );
}

export async function poolTasks(t: CakeTask): Promise<number> {
  const { deps, landing, campaign, cakeAt, cake, report } = t;
  const range = poolEpochs(cake);
  const { epoch, slot } = t.view.chain;
  if (!range || epoch < range.from || epoch > range.to) return 0;
  const toRead = poolsToRead(t, cake, epoch);
  const read = toRead.length > 0 ? (await fetchMany(landing.rpc, toRead)).accounts : new Map();
  for (const pool of toRead) {
    const data = read.get(pool)?.data as Uint8Array | undefined;
    const last = data ? lastUpdateOf(data) : null;
    if (last === null) continue;
    if (last >= epoch) {
      deps.memory.poolUpdated(pool, epoch);
      continue;
    }
    if (!updateDue(last, epoch, slot)) continue;
    const landed = await updatePool(landing, pool, data!).catch((e: unknown) => ({
      ok: false as const,
      refusal: null,
      detail: text(e),
    }));
    if (landed.ok === true) {
      report.poolsUpdated++;
      deps.memory.poolUpdated(pool, epoch);
    } else if (landed.ok === false) {
      deps.memory.failed(`pool:${pool}:${epoch}`, t.nowMs);
      if (landed.refusal)
        t.alert("cake_pool_update_failed", `${pool}:${epoch}`, { campaign, pool, refusal: landed.refusal });
      deps.log("cake-pool-update", { campaign, pool, detail: landed.detail });
    }
  }
  let recorded = 0;
  const due = t.missing.filter(
    (x) => isPoolSource(x.source) && x.window === "due" && deps.memory.poolUpdatedIn(x.pool!, epoch),
  );
  for (const m of due) {
    const key = `poolrec:${cakeAt}:${m.subject}:${m.what}`;
    if (!deps.memory.mayTry(key, t.nowMs)) continue;
    const landed = await recordPool(landing, cakeAt, campaign as Address, m.subject, m.what, m.pool!);
    if (landed.ok === true) {
      recorded++;
      deps.memory.done(key);
    } else if (landed.ok === false) {
      deps.memory.failed(key, t.nowMs);
      report.failed++;
      deps.log("cake-pool-record", { campaign, subject: m.subject, detail: landed.detail });
    }
  }
  return recorded;
}

/**
 * Purpose: the keyed `POST /joins/prepare` route (Sprint 38; its fix round): everything is resolved before the ledger
 *          counts the request, so a refused request spends no quota: the method (405), the body under 2 KB (413), the
 *          terms (join.ts, 400), the snapshot (503 `starting` until the first chain read: the campaign is never left
 *          unchecked), the campaign in it (404), the preparations' limits per key and in total (429) and a place in the
 *          gate on those in flight (503 `busy`). Then the ledger (`admit`, the last check), then the preparation,
 *          bounded in time: at the bound its RPC calls are aborted, its gate place is released (exactly once) and the
 *          caller is told 504 `prepare_timeout`. A program upgraded since the snapshot is 503 `program_upgraded` (A-8);
 *          any other failure 502 with a sentence and never its cause.
 * Version: 0.1.0
 * Sprint:  38 (the open API with keys, built switched off; its fix round)
 */
import type { PreparedJoin } from "@brot/sdk/tx";

import { createClientLimiter } from "../client-limit";
import { capped } from "../indexer-proxy";
import type { Snapshot } from "../snapshot";
import type { Store } from "../store";
import { keyedFail, keyedJson } from "./http";
import { BadTerms, MAX_TERMS_BYTES, parseJoinTerms, preparedBody, type JoinTerms, type Prepare } from "./join";
import { createGate, once, type KeyedLimits } from "./limits";

export type PresentedKey = { keyId: string; hash: string };
/** The ledger's word on a key, counted: the quota headers when accepted, the refusal otherwise. */
export type Admit = (key: PresentedKey) => Promise<Response | Record<string, string>>;

export function createPrepareRoute(d: {
  store: Store;
  prepare: Prepare;
  limits: KeyedLimits;
  now: () => number;
  admit: Admit;
}) {
  const joinKeys = createClientLimiter(d.limits.joinsPerKey, d.now);
  const joinsTotal = createClientLimiter(d.limits.joinsTotal, d.now);
  const gate = createGate(d.limits.joinsInFlight);

  async function run(terms: JoinTerms, snap: Snapshot, headers: Record<string, string>, release: () => void) {
    const controller = new AbortController();
    const deploySlot = typeof snap.deploySlot === "bigint" ? { deploySlot: snap.deploySlot } : {};
    let timer: ReturnType<typeof setTimeout> | undefined;
    const work = d.prepare(terms, { signal: controller.signal, ...deploySlot }).finally(release);
    const late = new Promise<"late">((done) => {
      timer = setTimeout(() => {
        controller.abort();
        release();
        done("late");
      }, d.limits.joinTimeoutMs);
    });
    try {
      const prepared: PreparedJoin | "late" = await Promise.race([work, late]);
      if (prepared === "late") return keyedFail(504, "prepare_timeout", "the chain did not answer in time", headers);
      return keyedJson(preparedBody(prepared), 200, headers);
    } catch (error) {
      if (error instanceof Error && error.name === "ProgramUpgraded")
        return keyedFail(503, "program_upgraded", "the program was just upgraded: try again shortly", headers);
      return keyedFail(502, "prepare_failed", "the join could not be prepared from the chain right now", headers);
    } finally {
      clearTimeout(timer);
      work.catch(() => {}); // a late failure is already answered
    }
  }

  return async function prepareRoute(request: Request, key: PresentedKey): Promise<Response> {
    if (request.method !== "POST") return keyedFail(405, "method_not_allowed", "POST only");
    const body = await capped(request, MAX_TERMS_BYTES);
    if (body === null) return keyedFail(413, "too_large", "At most 2 KB");
    let terms: JoinTerms;
    try {
      terms = parseJoinTerms(new TextDecoder().decode(body));
    } catch (error) {
      if (error instanceof BadTerms) return keyedFail(400, "bad_terms", error.message);
      throw error;
    }
    const snap = d.store.current();
    if (!snap) return keyedFail(503, "starting", "the first chain read has not finished", { "retry-after": "15" });
    if (!snap.rows.some((r) => r.address === terms.campaign))
      return keyedFail(404, "not_found", "no campaign at that address");
    if (!joinKeys.can(key.keyId) || !joinsTotal.can("all"))
      return keyedFail(429, "rate_limited", "Too many join preparations: try again later", { "retry-after": "60" });
    if (!gate.enter())
      return keyedFail(503, "busy", "Too many preparations at once: try again", { "retry-after": "2" });
    const release = once(() => gate.leave());
    let started = false;
    try {
      const admitted = await d.admit(key);
      if (admitted instanceof Response) return admitted;
      joinKeys.take(key.keyId);
      joinsTotal.take("all");
      started = true;
      return await run(terms, snap, admitted, release);
    } finally {
      if (!started) release();
    }
  };
}

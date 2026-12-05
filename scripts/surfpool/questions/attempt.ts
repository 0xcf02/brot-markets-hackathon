/**
 * Purpose: one question run in a fresh surfnet (Sprint 57, lane qw, F9 of Sprint 56's red team): the world's opening and the first `getSlot`
 *          are INSIDE the `try`, so a failure there is returned as the run's error (never thrown past the runner) and the surfnet is always
 *          stopped when it was opened. It takes its world, its scenario and its printer as arguments, so a test drives it with fakes.
 * Version: 0.1.0
 * Sprint:  57 (lane qw, item 3)
 */

/** What a run needs of its world: the RPC's `getSlot`, the stop of the surfnet, and whether the run pinned the epoch's start. */
export type RunWorld = { rpc: { call: <T>(method: string) => Promise<T> }; stop: () => void; pinned?: boolean };
export type RunDeps<W extends RunWorld> = {
  open: () => Promise<W>;
  scenario: (w: W, usdc: boolean) => Promise<string>;
  say: (tag: string, message: string) => void;
};
export type RunResult = { report: string | null; error: unknown; pinned: boolean };

/** One run: its report line (with seconds and slots) or the error; `w.stop()` runs whenever a world was opened. */
export async function runOnce<W extends RunWorld>(
  deps: RunDeps<W>,
  run: { q: string; currency: string; usdc: boolean },
): Promise<RunResult> {
  const started = Date.now();
  let w: W | undefined;
  try {
    w = await deps.open();
    const slot0 = await w.rpc.call<number>("getSlot");
    deps.say("run", `question ${run.q} in ${run.currency.toUpperCase()}`);
    const report = await deps.scenario(w, run.usdc);
    const slot1 = await w.rpc.call<number>("getSlot");
    const secs = Math.round((Date.now() - started) / 1000);
    return { report: `${report} (${secs} s, slots ${slot0} to ${slot1})`, error: null, pinned: w.pinned === true };
  } catch (error) {
    return { report: null, error, pinned: w?.pinned === true };
  } finally {
    w?.stop();
  }
}

/**
 * Purpose: ONE process-level `exit` listener (and one for SIGINT and one for SIGTERM) that kills every surfnet still alive, however
 *          many worlds a run opens: a surfnet registers its `stop` here and removes it when it stops, so a full question pass (76
 *          worlds) leaves one listener, not 76 (Node's warning threshold is 10), and a run that ends for any reason, a signal
 *          included, leaves no Surfpool behind. A signal's default ending is kept: after the surfnets are stopped, a signal nobody
 *          else listens to is raised again, so the process still dies by it (exit status 130 or 143 as before). The signal
 *          listeners are PREPENDED and stay installed through the stop, so a second signal during it finds ours still there and the
 *          surfnets still get stopped, and a caller's own handler (`on` or `once`, registered before or after ours) still runs: ours
 *          re-raises only when no other listener of that signal is left.
 * Version: 0.3.0 (prepended signal listeners kept through the stop, F1 of the Sprint 58 red team; 0.2.0 the signals; 0.1.0 the exit listener)
 * Sprint:  58 (lane qw; Sprint 56's red team F9)
 */

const live = new Set<() => void>();
let installed = false;

/** Runs every registered `stop` once; one that throws does not keep the others alive. */
function stopAll(): void {
  for (const stop of [...live]) {
    try {
      stop();
    } catch {
      // the process is leaving; the next surfnet still has to be killed
    }
  }
  live.clear();
}

/** Registers `stop` to run at the process's exit (the one listener is added by the first call); the returned function takes it off again. */
export function stopAtExit(stop: () => void): () => void {
  live.add(stop);
  if (!installed) {
    installed = true;
    process.once("exit", stopAll);
    for (const signal of ["SIGINT", "SIGTERM"] as const) {
      const onSignal = () => {
        stopAll();
        if (process.listenerCount(signal) > 1) return; // another handler owns the ending
        process.off(signal, onSignal);
        process.kill(process.pid, signal); // nobody else handles it: die by it, as before
      };
      process.prependListener(signal, onSignal);
    }
  }
  return () => void live.delete(stop);
}

/** How many surfnets are registered now (for the tests). */
export const registeredStops = () => live.size;

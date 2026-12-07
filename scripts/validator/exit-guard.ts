/**
 * Purpose: ONE process-level `exit` listener that kills every surfnet still alive, however many worlds a run opens: a surfnet
 *          registers its `stop` here and removes it when it stops, so a full question pass (76 worlds) leaves one listener, not 76
 *          (Node's warning threshold is 10), and a run that exits for any reason leaves no Surfpool behind.
 * Version: 0.1.0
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
  }
  return () => void live.delete(stop);
}

/** How many surfnets are registered now (for the tests). */
export const registeredStops = () => live.size;

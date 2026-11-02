/**
 * Purpose: what a Brioche page shows when it could not read the board's service (load.ts): the mascot, tired, and in
 *          words what happened and what to check, never the URL or the token. The page renders; nothing throws.
 * Version: 0.1.0
 * Sprint:  Brioche Q1, 2026-11-01
 */
import { Baked } from "./bits";

export function BriocheUnavailable({ message, status }: { message: string; status: number | null }) {
  return (
    <section
      className="flex flex-col items-center gap-3 rounded-[var(--r-lg)] border border-line bg-panel px-5 py-8 text-center"
      data-testid="brioche-unavailable"
      role="alert"
    >
      <Baked pose={status === 404 ? "skeptical" : "tired"} width={170} />
      <p className="m-0 font-display text-2xl font-bold">
        {status === 404 ? "No such board" : "The board is out of the oven"}
      </p>
      <p className="m-0 max-w-lg text-sm text-muted">{message}</p>
    </section>
  );
}

/**
 * Purpose: the week the Build log form opens with: this Monday's saved week when there is one (editing it), else a new
 *          week numbered after the last saved one, with the chain's fresh bakers and campaigns (or the last week's
 *          when the indexer did not answer), the last week's partner projects and community carried over to update,
 *          and the week's own bugs and lists empty. Pure, for load.ts and the tests.
 * Version: 0.1.0
 * Sprint:  the build log (outside the roadmap; asked by Lucas on 2026-11-06)
 */
import { WeekInput, type StoredWeek } from "./schemas";

export function draftOf(
  weeks: readonly StoredWeek[],
  monday: string,
  chain: { bakers: number; campaigns: number } | null,
): WeekInput {
  const same = weeks.find((w) => w.starts === monday);
  // The schema keeps the week's own fields and drops when and by whom it was saved.
  if (same) return WeekInput.parse(same);
  const last = weeks.at(-1);
  return {
    week: (last?.week ?? 0) + 1,
    starts: monday,
    bakers: chain?.bakers ?? last?.bakers ?? 0,
    campaigns: chain?.campaigns ?? last?.campaigns ?? 0,
    partners: last?.partners ?? { talking: 0, confirmed: 0 },
    community: last?.community ?? { discord: 0, x: 0, waitlist: 0 },
    bugsFixed: 0,
    releases: [],
    bugs: [],
  };
}

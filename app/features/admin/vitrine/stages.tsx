/**
 * Purpose: the stages of every send of the campaign, as a funnel per touch: how many sends were reserved, handed to
 *          Listmonk, delivered or bounced, opened, clicked (link scanners included), reached /welcome, got a reply,
 *          and left the list, each with its share of the touch's reserved sends. Read from the step times the database
 *          stamps on each send (brot-018-etapas.sql). A table, so a phone scrolls it sideways inside its card.
 * Version: 0.1.0 (2026-11-07)
 * Sprint:  Vitrine by campaign (2026-11-07)
 */
import { Card } from "@/components/ui/card";
import { pct, share, whole } from "./copy";
import { STAGE, STAGES_EMPTY, STAGES_HINT, STAGES_TITLE, touchLabel } from "./copy-campaign";
import { STAGE_NAMES, type Stages } from "./schemas-campaign";

export function StagesFunnel({ stages }: { stages: Stages }) {
  return (
    <Card as="section" aria-labelledby="vitrine-stages" className="space-y-3 p-5" data-testid="vitrine-stages">
      <h2 id="vitrine-stages" className="panel-head">
        {STAGES_TITLE}
        <span className="hint">{STAGES_HINT}</span>
      </h2>
      {stages.length === 0 ? (
        <p className="m-0 text-sm text-muted">{STAGES_EMPTY}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-xs">
            <thead>
              <tr className="text-left text-dim">
                <th scope="col" className="py-1.5 pr-3 font-medium">
                  <span className="sr-only">Toque</span>
                </th>
                {STAGE_NAMES.map((n) => (
                  <th key={n} scope="col" className="px-2 py-1.5 text-right font-medium">
                    {STAGE[n]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {stages.map((row) => (
                <tr key={row.touch} className="border-t border-line" data-testid={`stages-touch-${row.touch}`}>
                  <th scope="row" className="py-2 pr-3 text-left font-semibold whitespace-nowrap">
                    {touchLabel(row.touch)}
                  </th>
                  {STAGE_NAMES.map((n) => (
                    <td key={n} className="px-2 py-2 text-right tabular-nums">
                      <span className="block font-semibold">{whole(row[n])}</span>
                      {n === "claimed" ? null : (
                        <span className="block text-[11px] text-dim">{pct(share(row[n], row.claimed), 0)}</span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

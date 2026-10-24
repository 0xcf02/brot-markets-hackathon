/**
 * Purpose: the Bot-Discord tab's Points (GET /points): the leaderboard and the recent awards (who, how many, why, by
 *          whom and when). The award form and the point values' form are drawn by the page around it.
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
import { cx } from "@/components/ui/cx";
import { nameOf, whole } from "./format";
import { LocalTime } from "./local-time";
import type { Points } from "./schemas";
import { DataTable, EmptyRow, NUM, TD } from "./table";

export function PointsBoards({ data }: { data: Points }) {
  return (
    <div className="grid grid-cols-1 gap-5 min-[1180px]:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <DataTable
        id="points-board"
        title="Leaderboard"
        hint={`top ${data.leaderboard.length}`}
        left={2}
        head={["#", "Member", "Points"]}
      >
        {data.leaderboard.length === 0 ? <EmptyRow span={3} text="No points awarded yet." /> : null}
        {data.leaderboard.map((row) => (
          <tr key={row.person.id}>
            <td className={`${TD} font-display text-lg tabular-nums text-dim`}>{row.rank}</td>
            <td className={TD}>{nameOf(row.person)}</td>
            <td className={`${NUM} font-semibold`}>{whole(row.total)}</td>
          </tr>
        ))}
      </DataTable>
      <DataTable id="points-recent" title="Recent awards" left={4} head={["When", "Member", "Reason", "By", "Points"]}>
        {data.recent.length === 0 ? <EmptyRow span={5} text="No awards yet." /> : null}
        {data.recent.map((a, i) => (
          <tr key={`${a.at}-${a.person.id}-${i}`}>
            <td className={`${TD} text-muted`}>
              <LocalTime ms={a.at} />
            </td>
            <td className={TD}>{nameOf(a.person)}</td>
            <td className={`${TD} min-w-40`}>
              {a.reason}
              {a.ref ? <span className="block text-xs text-dim">{a.ref}</span> : null}
            </td>
            <td className={`${TD} text-muted`}>{a.by ?? "the bot"}</td>
            <td className={cx(NUM, "font-semibold", a.delta < 0 ? "text-no-fg" : "text-yes-fg")}>
              {a.delta > 0 ? `+${whole(a.delta)}` : whole(a.delta)}
            </td>
          </tr>
        ))}
      </DataTable>
    </div>
  );
}

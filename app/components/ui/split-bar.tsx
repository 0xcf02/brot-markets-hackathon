/**
 * Purpose: the pot as a bar: YES, then NO, then the prize as a neutral end cap that belongs to neither side (striped),
 *          then the prizes sponsors added (solid, their own colour), with a legend in text.
 * Version: 0.2.0 (2026-11-10: the sponsors' prizes as their own segment; 0.1.0, Sprint 09)
 * Sprint:  09 (site shell, theme and wallet; the design of Sprint -1)
 */
import { cx } from "./cx";

export function SplitBar({
  yes,
  no,
  prize,
  sponsor = 0,
  thin,
  names = { yes: "YES", no: "NO" },
}: {
  yes: number;
  no: number;
  prize: number;
  sponsor?: number;
  thin?: boolean;
  /** Sprint 47: the two sides' names (kind 19's answers), YES and NO otherwise. */
  names?: { yes: string; no: string };
}) {
  const total = yes + no + prize + sponsor;
  const share = (part: number) => (total > 0 ? `${(part / total) * 100}%` : "0%");
  return (
    <div>
      <div
        role="img"
        aria-label={`${names.yes} ${share(yes)}, ${names.no} ${share(no)}, prize ${share(prize)}${sponsor > 0 ? `, sponsors ${share(sponsor)}` : ""}`}
        className={cx("flex overflow-hidden rounded-full bg-track", thin ? "h-1.5" : "h-2.5")}
      >
        <span className="h-full bg-yes-bar" style={{ width: share(yes) }} />
        <span className="h-full bg-no-bar" style={{ width: share(no) }} />
        <span
          className="h-full bg-[repeating-linear-gradient(135deg,var(--prize-bar)_0_4px,transparent_4px_8px)]"
          style={{ width: share(prize) }}
        />
        <span className="h-full bg-[var(--sponsor-bar)]" style={{ width: share(sponsor) }} />
      </div>
    </div>
  );
}

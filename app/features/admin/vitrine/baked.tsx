/**
 * Purpose: Baked on top of the Vitrine page, saying the one thing that matters most right now (copy.ts, bakedSays):
 *          the mascot's pose that fits the line, from the site's own PNGs (public/mascot), and the line in a speech
 *          bubble. The pose is decoration; the line carries the meaning.
 * Version: 0.1.0
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02)
 */
import { asset } from "@/lib/base-path";
import type { Line } from "./copy";

export function Baked({ line }: { line: Line }) {
  return (
    <div className="flex items-end gap-3" data-testid="vitrine-baked">
      <img src={asset(`/mascot/${line.pose}.png`)} alt="" width={96} height={60} className="shrink-0" />
      <p
        role="status"
        className="relative m-0 rounded-md border border-line bg-panel px-4 py-3 text-sm font-medium shadow-[var(--shadow)]"
      >
        {line.text}
      </p>
    </div>
  );
}

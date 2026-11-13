/**
 * Purpose: the creation box's head (spec 3.12): the kicker, the title and, since the founder's /open redesign
 *          (2026-11-12), the lede in one line with its whole words in an "i" (what the creator earns, what opening
 *          costs, that the program checks every rule again when the wallet signs).
 * Version: 0.1.0
 * Sprint:  outside the roadmap: the /open redesign (2026-11-12)
 */
import { InfoTip } from "@/components/ui/info-tip";
import { BOX } from "./copy";
import { SHORT } from "./copy-short";

export function OpenHead() {
  return (
    <header className="space-y-2">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted">{BOX.kicker}</p>
      <h1 className="font-display text-4xl font-bold">{BOX.title}</h1>
      <p className="flex items-center gap-2 text-sm text-dim">
        {SHORT.lede}
        <InfoTip label={SHORT.about(BOX.title.toLowerCase())}>{BOX.lede}</InfoTip>
      </p>
    </header>
  );
}

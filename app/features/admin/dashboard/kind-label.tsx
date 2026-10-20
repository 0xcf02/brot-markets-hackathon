/**
 * Purpose: a campaign kind as the dashboard names it: the site's kind tile (its letter on the kind's colour) and its
 *          word ("Price", "Burn", "Graduation"…), from the program's kind name the indexer stores; an unknown kind is
 *          written as it came, with no tile.
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
import { KindTile } from "@/components/ui/kind-tile";
import { KIND_NAME } from "@/features/campaigns/readings";
import { KIND_LABEL } from "@/features/campaigns/sentence";

export function KindLabel({ kind }: { kind: string }) {
  const tile = KIND_NAME[kind];
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      {tile ? <KindTile kind={tile} small className="size-6 text-sm" /> : null}
      <span className="truncate">{KIND_LABEL[kind] ?? kind}</span>
    </span>
  );
}

/**
 * Purpose: the page of a planned section (sections.ts): its name, the sprint that brings it, and that nothing here
 *          reads or writes yet. The KOLs and BDs routes exist so Levain (Sprint 23) only fills them in; the sidebar
 *          keeps them disabled until then. The page checks the session like every other, so the route is no gap.
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
import { Card } from "@/components/ui/card";
import { requireAdminSession } from "./access/guard";
import { ADMIN } from "./copy";
import { sectionById } from "./sections";

export async function PlannedSection({ id }: { id: string }) {
  await requireAdminSession();
  const section = sectionById(id);
  const Icon = section.icon;
  return (
    <Card as="section" aria-labelledby={`admin-${id}`} className="space-y-3 p-6">
      <h1 id={`admin-${id}`} className="m-0 flex items-center gap-2 font-display text-4xl font-bold">
        <Icon className="size-7 text-dim" aria-hidden="true" />
        {ADMIN.planned.title(section.label)}
      </h1>
      <p className="m-0 inline-block rounded-full border border-line px-2 text-xs text-dim">{ADMIN.planned.badge}</p>
      <p className="m-0 max-w-prose text-sm text-muted">{ADMIN.planned.body}</p>
    </Card>
  );
}

/**
 * Purpose: /admin/pretzel/memory, the memories the chef reads: behind the guard, the project's, the team's and the
 *          partner's own, and the chef's proposals waiting (features/admin/pretzel/memory.tsx).
 * Version: 0.1.0
 * Sprint:  Pretzel F2 (2026-11-02)
 */
import { requireAdminSession } from "@/features/admin/access/guard";
import { loadMemories } from "@/features/admin/pretzel/chef-load";
import { MemoryView } from "@/features/admin/pretzel/memory";
import { PretzelUnavailable } from "@/features/admin/pretzel/unavailable";

export default async function Page() {
  await requireAdminSession();
  const read = await loadMemories();
  return read.ok ? <MemoryView memories={read.data} /> : <PretzelUnavailable failure={read} what="Memory" />;
}

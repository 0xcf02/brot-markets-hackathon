/**
 * Purpose: /admin/wallets, the team panel's Wallets tab: behind the guard, the platform's wallets and the changes
 *          prepared for the multisig (features/admin/wallets).
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
import { requireAdminSession } from "@/features/admin/access/guard";
import { WalletsPage } from "@/features/admin/wallets/wallets-page";

export default async function Page() {
  await requireAdminSession();
  return <WalletsPage />;
}

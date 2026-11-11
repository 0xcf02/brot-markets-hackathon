/**
 * Purpose: /admin/vitrine, the outreach dashboard of one campaign (`?c=<id>`; none, and Vitrine shows the newest that
 *          is not stopped): behind the guard, the overview and the list of campaigns read on the server from
 *          brot-vitrine (features/admin/vitrine), or what to check when the overview cannot be read, with the switcher
 *          still on top when the list could be read (an unknown `?c=` is Vitrine's 404, in words). The tab's title,
 *          line and sections are in the layout beside this page (since 2026-11-06, when the Build log joined Vitrine).
 * Version: 0.2.0 (2026-11-07: by campaign; 0.1.1, the title moved to the layout; 0.1.0, Vitrine)
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02); Vitrine by campaign (2026-11-07)
 */
import { requireAdminSession } from "@/features/admin/access/guard";
import { CampaignSwitcher } from "@/features/admin/vitrine/campaign-switcher";
import { campaignOfParam, loadCampaigns, loadOverview } from "@/features/admin/vitrine/load";
import { VitrineUnavailable } from "@/features/admin/vitrine/unavailable";
import { VitrineHome } from "@/features/admin/vitrine/vitrine-home";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function Page({ searchParams }: Props) {
  await requireAdminSession();
  const c = campaignOfParam((await searchParams).c);
  const [read, list] = await Promise.all([loadOverview(c), loadCampaigns()]);
  const campaigns = list.ok ? list.data.campaigns : null;
  return (
    <div className="min-w-0 space-y-5" data-testid="admin-vitrine">
      {read.ok ? (
        <VitrineHome overview={read.data} campaigns={campaigns} />
      ) : (
        <>
          {campaigns ? <CampaignSwitcher campaigns={campaigns} current={null} /> : null}
          <VitrineUnavailable failure={read} />
        </>
      )}
    </div>
  );
}

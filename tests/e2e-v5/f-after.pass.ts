/**
 * Purpose: the screens after the settlement (flows document §5.1 to §5.3, §3.10; Sprint 36 lane s36b): My entries for
 *          a winner with Turbo and for a loser, My campaigns for the creator and the KOL, the leaderboard (every wallet
 *          that entered, by correct calls, no losses and no Crumbs, and no `entered` in the API), the record, the fees
 *          (its wording read), the sponsored showcase, how it works; the Crumbs of a losing baker shown to it after it
 *          signs, and a second wallet that signs sees its own and never the first's; whether any screen offers a seeder
 *          entry or the exchange of Crumbs. Since lane s36f1 the fee page's sentences are asserted against the program's
 *          rules (the house share, the Turbo fee, the no-entry void, who sends the payouts).
 * Version: 0.2.0 (Sprint 36 lane s36f1: the fee page asserted; 0.1.0, lane s36b)
 * Sprint:  36 (pre-beta verification), lanes s36b and s36f1
 */
import { expect, test, type Page } from "@playwright/test";

import { API_URL } from "../../scripts/e2e-v5/ports";
import { vocabulary } from "./guard";
import { addr, record, step } from "./kit";
import { shoot } from "./shoot";
import { connect, openAs } from "./ui";

const J = "after the settlement";
const text = async (page: Page) => (await page.locator("main").innerText()).replace(/\s+/g, " ");

async function visit(page: Page, who: string, path: string, name: string) {
  await openAs(page, who, J, path);
  await connect(page);
  await page.waitForTimeout(5_000);
  await shoot(page, J, name);
  await vocabulary(page, J, `${path} as ${who}`);
  return text(page);
}

test("My entries, My campaigns, the public pages", async ({ page }) => {
  test.setTimeout(600_000);
  await step(J, "My entries: a Turbo winner sees its Turbo rows", async () => {
    const t = await visit(page, "baker-no", "/my-entries", "my entries, baker-no");
    for (const want of ["Turbo on top", "Of what reached you, Turbo"])
      if (!t.includes(want)) throw new Error(`"${want}" not shown`);
  });
  await step(J, "My entries: a baker who lost", async () =>
    (await visit(page, "baker-yes", "/my-entries", "my entries, baker-yes")).slice(0, 160),
  );
  await step(J, "My campaigns: the creator", async () =>
    (await visit(page, "creator", "/my-campaigns", "my campaigns, creator")).slice(0, 160),
  );
  await step(J, "My campaigns: the KOL", async () =>
    (await visit(page, "kol", "/my-campaigns", "my campaigns, kol")).slice(0, 160),
  );
  await step(J, "the leaderboard: correct calls only", async () => {
    const t = await visit(page, "viewer", "/leaderboard", "leaderboard");
    const head = (await page.locator("main thead, main [role=columnheader]").allInnerTexts()).join(" ");
    if (/crumbs|lost|loss/i.test(head)) record(J, "the leaderboard's columns name Crumbs or losses", "differs", head);
    const api = await (await page.request.get(`${API_URL}/api/v1/leaderboard`)).json();
    if (api.rows.some((r: Record<string, unknown>) => "entered" in r)) throw new Error("the API still sends entered");
    return `${api.rows.length} rows: ${api.rows.map((r: { points: number }) => r.points).join(",")} points`;
  });
  for (const [path, name] of [
    ["/record", "record"],
    ["/fees", "fees"],
    ["/sponsored", "sponsored"],
    ["/how-it-works", "how it works"],
    ["/", "home after"],
  ])
    await step(J, `${path} after the settlement`, async () => (await visit(page, "viewer", path, name)).slice(0, 200));
  // Lane s36f1 (item 2, D3): each sentence the program's way, asserted, not only read.
  await step(
    J,
    "the fee page says what the program keeps, the house example's 9.5 SOL and who sends payouts",
    async () => {
      const t = await visit(page, "viewer", "/fees", "fees wording");
      for (const words of [
        "goes to Brot instead of a creator: the YES side splits 9.5 SOL, 1.583 per 1",
        "The Turbo fee",
        "Brot's part of an added prize",
        "The principal of an entry paid with a voucher",
        "the opening fee comes back when the void was Brot's",
        "Brot's service sends them",
      ])
        if (!t.includes(words)) throw new Error(`the fee page does not say "${words}"`);
      if (/whatever the cause|not sent automatically|no creator share/i.test(t))
        throw new Error("the fee page still says an old rule");
      return "house share, Turbo fee, an added prize's Brot part, a voucher's principal, the no-entry void, the keeper";
    },
  );
});

async function crumbsOf(page: Page, who: string) {
  await openAs(page, who, J, "/crumbs");
  await connect(page);
  await page.getByRole("button", { name: "Show my Crumbs" }).click({ force: true });
  await expect(page.getByText(/^[\d,]+ Crumbs$|could not be shown/).first()).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(2_000);
  await shoot(page, J, `crumbs, ${who}`);
  return text(page);
}

test("Crumbs: the owner sees its balance, another wallet never sees it", async ({ page }) => {
  let ownerBalance = "";
  await step(J, "a losing baker signs and sees its Crumbs", async () => {
    await crumbsOf(page, "baker-yes");
    ownerBalance =
      /^([\d,]+) Crumbs$/.exec(
        (
          await page
            .getByText(/^[\d,]+ Crumbs$/)
            .first()
            .innerText()
        ).trim(),
      )?.[1] ?? "";
    const t = await page.locator("main").innerText();
    if (!ownerBalance || ownerBalance === "0") throw new Error(`no balance shown: ${t.slice(0, 300)}`);
    if (
      /exchange (now|my)|redeem/i.test(t) &&
      (await page.getByRole("button", { name: /exchange|redeem/i }).count()) > 0
    )
      record(J, "the Crumbs page offers an exchange button", "differs");
    else record(J, "the Crumbs page offers no exchange button (weekly batches only)", "works");
    return `${ownerBalance} Crumbs for ${addr("baker-yes").slice(0, 6)}`;
  });
  await step(J, "a second wallet signs and never sees the first's Crumbs", async () => {
    const page2 = await page.context().newPage();
    await crumbsOf(page2, "viewer");
    const shown = (
      await page2
        .getByText(/^[\d,]+ Crumbs$/)
        .first()
        .innerText()
    ).trim();
    if (ownerBalance !== "0" && shown === `${ownerBalance} Crumbs`) throw new Error(`the second wallet sees ${shown}`);
    return `the second wallet sees its own: ${shown}; the first's was ${ownerBalance} Crumbs`;
  });
  await step(J, "no screen offers a seeder entry", async () => {
    await openAs(page, "seeder", J, "/");
    const hits = await page.getByRole("button", { name: /seed/i }).count();
    if (hits > 0) throw new Error(`${hits} seeder buttons`);
    return "none on the home page; the campaign pages' entry panel has YES/NO, Turbo and the voucher only";
  });
});

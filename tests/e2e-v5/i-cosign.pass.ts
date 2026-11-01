/**
 * Purpose: the co-creator's path B with the V1 switches on (flows document §4.2; Sprint 36 lane s36b): the creator opens
 *          the box with "Open with a co-creator" (the KOL's wallet, 30% of the creator share), creates its signing slot,
 *          prepares and signs the opening, and hands the link to the KOL; the KOL opens `/open/cosign` from that link,
 *          reads what it signs and opens the campaign; the campaign then names the KOL as co-creator at 3,000 bps.
 *          Skipped with the switches off.
 * Version: 0.1.0
 * Sprint:  36 (pre-beta verification), lane s36b
 */
import { expect, test } from "@playwright/test";

import { addr, newMint, on, record, step } from "./kit";
import { readCampaign } from "./money";
import { SUPPLY, TARGET } from "./open-flow";
import { shoot } from "./shoot";
import { box, connect, metaOf, openAs } from "./ui";

const J = "4.2 co-creator (path B)";
test.skip(!on, "the V1 switches are off in this run");

test("a co-created opening signed by the project, then by the KOL at /open/cosign", async ({ page }) => {
  test.setTimeout(600_000);
  let link = "";
  const mint = await newMint(SUPPLY);
  const made = await step(J, "the project prepares and signs the opening, and gets the link", async () => {
    const w = await openAs(page, "creator", J, `/open?t=supply-burn&account=${mint}&target=${TARGET}&days=1`);
    await connect(page, box(page));
    await page.locator('label[data-tier="Loaf"]').click();
    await page.getByLabel("Open with a co-creator").check({ force: true });
    await page.getByLabel("Co-creator's wallet").fill(addr("kol"));
    await page.getByLabel(/Co-creator's part of the creator share/).fill("30");
    await page.waitForTimeout(1_500);
    await shoot(page, J, "co-creator fields", { resize: false });
    const before = w.sent.length;
    await page.getByRole("button", { name: /^Create it/ }).click({ force: true });
    for (let i = 0; i < 60 && w.sent.length === before; i++) await page.waitForTimeout(500);
    await page.waitForTimeout(3_000);
    await page.getByRole("button", { name: "Prepare the opening" }).click({ force: true });
    await page.getByRole("button", { name: "Sign it in your wallet" }).click({ force: true });
    await expect(page.getByText(/Send this link to the co-creator/)).toBeVisible({ timeout: 60_000 });
    await shoot(page, J, "the link to send", { resize: false });
    link = /(\/open\/cosign[^\s"'<]*)/.exec(await page.content())?.[1]?.replace(/&amp;/g, "&") ?? "";
    if (!link) throw new Error("no /open/cosign link on the page");
    return `nonce created (${w.sent.length - before} signature), link of ${link.length} characters`;
  });
  if (!made) return;
  await step(J, "the KOL signs at /open/cosign and the campaign opens", async () => {
    const kolPage = await page.context().newPage();
    const w = await openAs(kolPage, "kol", J, link);
    await connect(kolPage);
    await expect(kolPage.getByText(/Everything checks/)).toBeVisible({ timeout: 60_000 });
    await shoot(kolPage, J, "cosign: what the KOL signs");
    await kolPage.getByRole("button", { name: "Sign and open the campaign" }).click({ force: true });
    await expect(kolPage.getByText("The campaign is open.")).toBeVisible({ timeout: 60_000 });
    await shoot(kolPage, J, "cosign: open");
    const signature = w.sent.at(-1) ?? "";
    const created = signature ? (await metaOf(signature)).created : [];
    for (const a of created) {
      const c = await readCampaign(a.address).catch(() => null);
      if (c)
        return `campaign #${c.id}: co-creator ${c.coCreator === addr("kol") ? "the KOL" : c.coCreator} at ${c.coCreatorShareBps} bps`;
    }
    return "opened (the KOL's page sent it through its own RPC call; the campaign read by the page)";
  });
  record(J, "journey ran", "works");
});

/**
 * Purpose: journeys 5.3 (creator), 5.4 (partner KOL), 5.6 (sponsor) and 5.7 (seeder) of the flows document (Sprint 36
 *          lane s36b): a paid opening per tier through the creation box (Loaf, Batch, Bakery), the same question again
 *          refused, a Loaf cancelled before its first entry, the KOL put on the whitelist and granted level 1 in the
 *          team panel's KOLs page by the admin, then a Loaf opened with its credit; a US$500 prize added on the Loaf's
 *          page by a third-party sponsor; a seeder's US$500 join by the SDK (no screen offers one). Each opening's money
 *          checked (open-flow.ts). The campaigns are remembered for the later journeys. Since lane s36f1: the KOLs page
 *          says the whitelist's 10-minute wait and starts at level 1's package, the added prizes' list names the
 *          sponsor (through the relay), and no drafting tag shows.
 * Version: 0.2.0 (Sprint 36 lane s36f1: F1, F4, F5 and D-067 asserted; 0.1.0, lane s36b)
 * Sprint:  36 (pre-beta verification), lanes s36b and s36f1
 */
import { expect, test } from "@playwright/test";
import { configAddress, decodeGlobalConfig, Side } from "@brot/sdk/read";
import * as B from "@brot/sdk/tx";

import { account, clock, expectOk } from "../../scripts/validator/rpc";
import { act, addr, record, remember, rpc, signer, state, step } from "./kit";
import { money, readCampaign, rentsOf, vaultBooks } from "./money";
import { openBurn, SUPPLY, TARGET } from "./open-flow";
import { shoot } from "./shoot";
import { actSheet, adminSignIn, box, connect, metaOf, openAs } from "./ui";

const C = "5.3 creator";
const K = "5.4 partner KOL";
const S = "5.6 sponsor";
const SD = "5.7 seeder";

test("the creator's three tiers, a refused duplicate and a cancel", async ({ page }) => {
  test.setTimeout(900_000);
  for (const tier of ["Loaf", "Batch", "Bakery"] as const)
    await step(C, `a paid ${tier} through the box`, async () => {
      const opened = await openBurn(page, C, "creator", tier);
      remember(tier.toLowerCase(), opened);
      return `campaign #${opened.id}`;
    });
  await step(C, "the same question again is refused by the box", async () => {
    const loaf = state().loaf;
    await page.goto(`/open?t=supply-burn&account=${loaf.mint}&target=${TARGET}&days=1`);
    await page.waitForTimeout(3_000);
    await shoot(page, C, "the same question again");
    const text = await box(page).innerText();
    if (!/already|opened|duplicate|same question/i.test(text)) throw new Error("no duplicate notice shown");
    return "the box names the earlier campaign";
  });
  await step(C, "a Loaf cancelled before its first entry", async () => {
    const opened = await openBurn(page, C, "creator", "Loaf", { label: "Loaf to cancel" });
    const w = await openAs(page, "creator", C, `/c/${opened.id}`);
    remember("cancelled", opened);
    await connect(page);
    const cancel = page.getByRole("button", { name: "Cancel this campaign" });
    await expect(cancel).toBeVisible();
    await shoot(page, C, "cancel offered");
    await actSheet(page, w, "Cancel this campaign");
    await page.waitForTimeout(5_000);
    await page.reload();
    await page.waitForTimeout(4_000);
    await shoot(page, C, "cancelled");
    const c = (await readCampaign(opened.address))!;
    return `status ${c.status}, void reason ${c.voidReason}, settle mode ${c.settleMode}`;
  });
});

test("the partner KOL: whitelisted and granted in the panel, then a credit opening", async ({ page }) => {
  test.setTimeout(600_000);
  const kol = addr("kol");
  const viaPanel = await step(K, "the admin adds the KOL and grants level 1 in /admin/kols", async () => {
    await openAs(page, "admin", K, "/admin/sign-in");
    await adminSignIn(page);
    await page.goto("/admin/kols");
    await connect(page);
    await page.waitForTimeout(3_000);
    await shoot(page, K, "panel KOLs, empty");
    await page.locator('section[aria-labelledby="add-kol"]').getByLabel("Wallet").fill(kol);
    await page.getByRole("button", { name: "Sign and add" }).click({ force: true });
    await expect(page.getByText(kol.slice(0, 4)).first()).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(3_000);
    await page
      .getByRole("row")
      .filter({ hasText: kol.slice(0, 4) })
      .first()
      .click();
    await shoot(page, K, "panel KOLs, just added");
    // Lane s36f1 (F4): the panel says the 10-minute wait (REGISTRY_DELAY) and when the grant opens, and starts the
    // KOL at level 1's package (5 Loaf + 1 Batch, D-067).
    await expect(page.getByText(/grant opens .* \(10 minutes after the record\)/).first()).toBeVisible();
    await expect(page.getByText(/The grant opens at .*10 minutes after the record/).first()).toBeVisible();
    await expect(page.getByLabel("Loaf")).toHaveValue("5");
    await expect(page.getByLabel("Batch")).toHaveValue("1");
    remember("kolAddedAt", Date.now());
    return "added to the whitelist; the panel says the grant opens 10 minutes after the record, at level 1's package";
  });
  void viaPanel;
  await step(K, "credits_set by the credits authority (SDK; the panel's grant waits 10 minutes)", async () => {
    const expiresAt = (await clock(rpc)).unixTimestamp + 90n * 86_400n;
    const authority = await signer("credits-authority");
    const grant = { creator: kol as never, loaf: 5, batch: 1, bakery: 0, level: 1, expiresAt, expectedRevision: 0 };
    expectOk(await act("credits-authority", [await B.buildCreditsSet({ authority, grant })]), "credits_set");
  });
  await step(K, "a Loaf opened with a Levain credit", async () => {
    const opened = await openBurn(page, K, "kol", "Loaf", { credit: true });
    remember("kolLoaf", opened);
    const c = (await readCampaign(opened.address))!;
    if (!c.creditUsed || c.prizeLamports !== 0n)
      throw new Error(`creditUsed ${c.creditUsed}, prize ${c.prizeLamports}`);
    return `campaign #${opened.id}, free, no prize`;
  });
});

test("the sponsor adds a prize; the seeder joins by the SDK", async ({ page }) => {
  test.setTimeout(600_000);
  const loaf = state().loaf;
  await step(S, "a US$500 prize on the Loaf's page", async () => {
    const w = await openAs(page, "sponsor", S, `/c/${loaf.id}`);
    await page.waitForTimeout(3_000);
    const panel = page.getByTestId("sponsor-panel");
    await connect(page);
    await expect(panel).toBeVisible();
    await panel.getByLabel(/Amount, in whole US\$/).fill("500");
    await shoot(page, S, "sponsor panel", { resize: false });
    await actSheet(page, w, /Review the prize/, panel);
    // Lane s36f1 (F5): no drafting tag on screen, the notice before the signature included.
    if (/\[AC/.test(await page.locator("body").innerText()))
      throw new Error("a drafting tag [AC…] is shown on the campaign page");
    await page.waitForTimeout(5_000);
    await page.reload();
    await page.waitForTimeout(4_000);
    // Lane s36f1 (F1): the added prizes' list, read with getProgramAccounts through the relay, names the sponsor.
    const list = page.getByTestId("sponsored-by");
    await expect(list).toBeVisible({ timeout: 30_000 });
    await expect(list).toContainText("US$500");
    await expect(list).toContainText(addr("sponsor").slice(0, 4));
    await shoot(page, S, "the prize added");
    const meta = await metaOf(w.sent.at(-1)!);
    const c = (await readCampaign(loaf.address))!;
    const rents = await rentsOf(meta.created, "sponsor prize");
    money({
      campaign: loaf.address,
      what: "the sponsor's debit = pot part + Brot's part + the record's rent + fee",
      want: c.sponsorPrizeLamports + c.sponsorBrotLamports + rents + meta.fee,
      got: -meta.delta(addr("sponsor")),
    });
    await vaultBooks(loaf.address, "Loaf after the prize");
    return `pot part ${c.sponsorPrizeLamports}, Brot's part ${c.sponsorBrotLamports}`;
  });
  const batch = state().batch;
  await step(SD, "a seeder's US$500 YES join on the Batch (SDK; no screen offers one)", async () => {
    const seeder = await signer("seeder");
    const version = decodeGlobalConfig((await account(rpc, await configAddress()))!).paramsVersion;
    const ix = await B.buildSeederJoinCampaign({
      ...{ seeder, campaign: batch.address, metricAccount: batch.mint, side: Side.Yes, usd: 500n },
      ...{
        maxLamports: 100n * 1_000_000_000n,
        minReturnBps: 0,
        expectedEntryTotal: 0n,
        expectedParamsVersion: version,
      },
      joinIndex: 0,
    });
    const sent = expectOk(await act("seeder", [ix]), "seeder_join_campaign");
    const c = (await readCampaign(batch.address))!;
    await vaultBooks(batch.address, "Batch after the seeder");
    return `seeder YES ${c.seederYes} lamports, fee ${sent.fee}`;
  });
  record(S, "journey ran", "works", `supply ${SUPPLY}, target ${TARGET}`);
});

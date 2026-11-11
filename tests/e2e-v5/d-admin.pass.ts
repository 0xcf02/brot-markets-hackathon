/**
 * Purpose: journeys 5.9 to 5.11 in the team panel (flows document; Sprint 36 lane s36b), local stack only: the admin
 *          signs in (a signed message, no transaction) and every panel page is photographed; the switches' planner at
 *          `/admin/switches` turns SEEDER off and on again, each flip signed by the admin's wallet and read back from the
 *          config; a team key signs in too, and a wallet off the team's list is refused.
 * Version: 0.1.0
 * Sprint:  36 (pre-beta verification), lane s36b
 */
import { expect, test, type Page } from "@playwright/test";
import { configAddress, decodeGlobalConfig } from "@brot/sdk/read";

import { programAccounts } from "../../scripts/surfpool/switches-ledger";
import { account } from "../../scripts/validator/rpc";
import { record, rpc, step } from "./kit";
import { shoot } from "./shoot";
import { adminSignIn, connect, openAs } from "./ui";

const J = "5.10 admin and the panel";
const PAGES = [
  "",
  "balances",
  "roles",
  "switches",
  "kols",
  "house",
  "sponsors",
  "seeders",
  "bds",
  "crumbs",
  "payouts",
  "wallets",
  "discord",
];
const SEEDER = 2;

const features = async () => decodeGlobalConfig((await account(rpc, await configAddress()))!).switches.featuresEnabled;

async function flipSeeder(page: Page, label: string) {
  await page.goto("/admin/switches");
  await connect(page);
  await expect(page.locator("#feature-seeder")).toBeVisible({ timeout: 30_000 });
  const before = await features();
  await page.locator("#feature-seeder").click();
  await shoot(page, J, `switches: ${label} planned`, { resize: false });
  await page.getByRole("button", { name: "Prepare: set the switches" }).click({ force: true });
  await page.getByRole("button", { name: "Sign and send with the wallet" }).click({ force: true });
  await expect(page.getByText(/Sent by the wallet/)).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(3_000);
  const after = await features();
  if ((before ^ after) !== SEEDER) throw new Error(`features ${before} -> ${after}, not the SEEDER bit alone`);
  return `features ${before} -> ${after}`;
}

test("the admin's panel and the switches' planner", async ({ page }) => {
  test.setTimeout(600_000);
  const signedIn = await step(J, "the admin signs in with a signed message", async () => {
    await openAs(page, "admin", J, "/admin/sign-in");
    await shoot(page, J, "sign-in");
    await adminSignIn(page);
  });
  if (!signedIn) return;
  for (const p of PAGES)
    await step(J, `/admin/${p}`, async () => {
      const response = await page.goto(`/admin/${p}`);
      await connect(page);
      await page.waitForTimeout(3_000);
      await shoot(page, J, `panel /admin/${p}`);
      const text = (await page.locator("main").innerText()).replace(/\s+/g, " ");
      if (/not configured|could not be read|failed/i.test(text))
        record(
          J,
          `/admin/${p} says a part is unavailable`,
          "differs",
          text.match(/[^.]*(not configured|could not be read|failed)[^.]*/i)?.[0] ?? "",
        );
      return `${response?.status()}`;
    });
  await step("RT-7", "the panel's balances against the sum of the campaign vaults", async () => {
    await page.goto("/admin/balances");
    await connect(page);
    await page.waitForTimeout(4_000);
    const vaults = (await programAccounts({ rpc } as never)).filter((a) => a.tag === "none");
    const held = vaults.reduce((n, a) => n + a.lamports, 0n);
    const t = (await page.locator("main").innerText()).replace(/\s+/g, " ");
    const lines =
      t
        .match(/[^.]{0,80}(reserve|vault|held)[^.]{0,80}/gi)
        ?.slice(0, 4)
        .join(" | ") ?? "no reserve line";
    return `${vaults.length} vaults hold ${held} lamports on-chain; the page says: ${lines}`;
  });
  await step(J, "SEEDER off through the planner", () => flipSeeder(page, "SEEDER off"));
  await step(J, "SEEDER on again through the planner", () => flipSeeder(page, "SEEDER on"));
});

test("a team key signs in; a wallet off the list is refused", async ({ page }) => {
  await step("5.9 team member", "team1 signs in to the panel", async () => {
    await openAs(page, "team1", "5.9 team member", "/admin/sign-in");
    await adminSignIn(page);
    await page.goto("/admin");
    await page.waitForTimeout(3_000);
    await shoot(page, "5.9 team member", "panel as a team key");
  });
  await step("5.9 team member", "a baker's wallet is refused at the sign-in", async () => {
    const other = await page.context().newPage();
    await openAs(other, "viewer", "5.9 team member", "/admin/sign-in");
    await other
      .getByRole("button", { name: /Connect a team wallet|^Connect/ })
      .first()
      .click({ force: true });
    await other
      .getByRole("dialog", { name: "Connect a wallet" })
      .getByRole("button", { name: /QA Test Wallet/ })
      .click({ force: true });
    await other.waitForTimeout(3_000);
    const t = await other.locator("main").innerText();
    if ((await other.getByRole("button", { name: /^Sign in with/ }).count()) > 0 && !/not on the team/i.test(t))
      throw new Error(`a non-team wallet is offered the sign-in: ${t.replace(/\s+/g, " ").slice(0, 200)}`);
    await shoot(other, "5.9 team member", "sign-in refused");
  });
});

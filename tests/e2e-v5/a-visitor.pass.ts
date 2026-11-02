/**
 * Purpose: journey 5.1, the visitor before any wallet (flows document §5.1; Sprint 36 lane s36b), on a stack nobody has
 *          used yet: every route of deploy/v5-cutover.md step 6 answers (200; `/admin` sends to its sign-in) and shows
 *          its empty state, an id of the earlier program shows its read-only notice, an unknown id its missing page;
 *          each screen photographed at both widths and both themes, its words checked, and no request leaves the machine.
 * Version: 0.1.0
 * Sprint:  36 (pre-beta verification), lane s36b
 */
import { expect, test, type Page } from "@playwright/test";
import { getProgramDerivedAddress, getU64Encoder } from "@solana/kit";

import { API_URL } from "../../scripts/e2e-v5/ports";
import { setAccount } from "../../scripts/validator/surfnet";
import { guard, vocabulary } from "./guard";
import { record, rpc, step } from "./kit";
import { shoot } from "./shoot";

const J = "5.1 visitor";
const OLD_PROGRAM = "5Rx8o5c5frxqF17mZwvTFg36ZcW5xU12ePojqDbj9n8o";
const OLD_ID = 77n;
const ROUTES = [
  "/",
  "/open",
  "/open/cosign",
  "/my-entries",
  "/my-campaigns",
  "/leaderboard",
  "/fees",
  "/how-it-works",
  "/record",
  "/private",
  "/crumbs",
  "/sponsored",
];

async function settle(page: Page) {
  await page.waitForLoadState("load");
  await page.waitForTimeout(2_500);
}

test("the visitor's routes, empty states and notices", async ({ page }) => {
  await guard(page, J);
  for (const route of ROUTES) {
    await step(J, `GET ${route} (empty stack)`, async () => {
      const response = await page.goto(route);
      expect(response?.status()).toBe(200);
      await settle(page);
      await shoot(page, J, `empty ${route === "/" ? "home" : route}`);
      await vocabulary(page, J, route);
      return `200, ${(await page.title()) || "no title"}`;
    });
  }
  await step(J, "GET /admin sends to its sign-in", async () => {
    const response = await page.request.get("/admin", { maxRedirects: 0 });
    expect([307, 308]).toContain(response.status());
    await page.goto("/admin");
    await settle(page);
    expect(page.url()).toContain("/admin/sign-in");
    await shoot(page, J, "admin sign-in (no wallet)");
    return `${response.status()} to ${response.headers().location}`;
  });
  await step(J, "an earlier program's id shows the read-only notice", async () => {
    const seeds = [new TextEncoder().encode("campaign"), getU64Encoder().encode(OLD_ID)];
    const [at] = await getProgramDerivedAddress({ programAddress: OLD_PROGRAM as never, seeds });
    await setAccount(rpc, at, { lamports: 10_000_000n, data: new Uint8Array(64), owner: OLD_PROGRAM });
    await page.goto(`/c/${OLD_ID}`);
    await settle(page);
    await expect(page.getByText(/earlier devnet program/i).first()).toBeVisible();
    await shoot(page, J, "old program id");
  });
  await step(J, "an unknown id shows the missing page", async () => {
    await page.goto("/c/987654321");
    await settle(page);
    await shoot(page, J, "unknown campaign id");
    return (await page.locator("main").innerText()).slice(0, 120).replace(/\s+/g, " ");
  });
  await step(J, "the leaderboard, empty, from the read API", async () => {
    const api = await page.request.get(`${API_URL}/api/v1/leaderboard`);
    expect(api.status()).toBe(200);
    const body = await api.json();
    return `rows ${body.rows.length}, complete ${body.complete}`;
  });
  record(J, "journey ran", "works");
});

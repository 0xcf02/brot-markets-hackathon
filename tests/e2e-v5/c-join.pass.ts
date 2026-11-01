/**
 * Purpose: journey 5.2, the baker (flows document §5.2 and §3.4, §3.6, §3.9; Sprint 36 lane s36b): entries through the
 *          campaign page's entry panel on YES and on NO, with and without Turbo, on every campaign the creators opened;
 *          a voucher loaded by the voucher authority (the SDK: the panel's batch needs a week's Crumbs) and spent with
 *          "Pay with a voucher" on the site, through the relay (since lane s36f1, with no SDK fallback). Each entry's
 *          money: the baker's debit = the amount + its Turbo (`turboSurcharge` at the campaign's own rate) + each
 *          created account's rent + the fee; then each vault against its books.
 * Version: 0.2.0 (Sprint 36 lane s36f1: the voucher through the site only; 0.1.0, lane s36b)
 * Sprint:  36 (pre-beta verification), lanes s36b and s36f1
 */
import { expect, test, type Page } from "@playwright/test";
import { turboSurcharge, voucherAddress } from "@brot/sdk/read";
import * as B from "@brot/sdk/tx";

import { expectOk } from "../../scripts/validator/rpc";
import { act, addr, record, remember, signer, SOL, state, step } from "./kit";
import { money, readCampaign, rentsOf, vaultBooks } from "./money";
import { shoot } from "./shoot";
import { actSheet, chooseEntry, confirmEntry, connect, entryPanel, metaOf, openAs, sheet, signEntry } from "./ui";

const J = "5.2 baker";
type Plan = { campaign: string; who: string; side: "YES" | "NO"; sol: string; turbo?: boolean };

async function enter(page: Page, p: Plan, shots: boolean) {
  const c = state()[p.campaign];
  const w = await openAs(page, p.who, J, `/c/${c.id}`);
  await connect(page, entryPanel(page));
  await chooseEntry(page, p.side, p.sol, p.turbo);
  await page.waitForTimeout(1_000);
  if (shots) await shoot(page, J, `${p.campaign} ${p.side}${p.turbo ? " Turbo" : ""}: the panel`, { resize: false });
  await signEntry(page);
  if (shots) await shoot(page, J, `${p.campaign} ${p.side}${p.turbo ? " Turbo" : ""}: the review`, { resize: false });
  await confirmEntry(page);
  if (shots) await shoot(page, J, `${p.campaign} ${p.side}${p.turbo ? " Turbo" : ""}: you're in`);
  await sheet(page)
    .getByRole("button", { name: "Done" })
    .click({ force: true })
    .catch(() => undefined);
  const meta = await metaOf(w.sent.at(-1)!);
  const campaign = (await readCampaign(c.address))!;
  const amount = BigInt(Math.round(Number(p.sol) * 1e9));
  const turbo = p.turbo ? turboSurcharge(amount, campaign.turboSurchargeBps) : 0n;
  const rents = await rentsOf(meta.created, `${p.who} on ${p.campaign}`);
  money({
    campaign: c.address,
    what: `${p.who} ${p.side} ${p.sol} SOL${p.turbo ? " + Turbo" : ""} on ${p.campaign}: debit = amount + Turbo ${turbo} + rents + fee ${meta.fee}`,
    want: amount + turbo + rents + meta.fee,
    got: -meta.delta(addr(p.who)),
  });
  return `${p.sol} SOL${p.turbo ? `, Turbo ${turbo} lamports` : ""}`;
}

const PLAN: Plan[] = [
  { campaign: "loaf", who: "baker-yes", side: "YES", sol: "1" },
  { campaign: "loaf", who: "baker-no", side: "NO", sol: "2", turbo: true },
  { campaign: "loaf", who: "baker-turbo", side: "YES", sol: "1", turbo: true },
  { campaign: "batch", who: "baker-yes", side: "YES", sol: "0.5" },
  { campaign: "batch", who: "baker-no", side: "NO", sol: "0.5" },
  { campaign: "bakery", who: "baker-yes", side: "YES", sol: "0.3" },
  { campaign: "bakery", who: "baker-no", side: "NO", sol: "0.6" },
  { campaign: "kolLoaf", who: "baker-yes", side: "YES", sol: "0.5", turbo: true },
  { campaign: "kolLoaf", who: "baker-no", side: "NO", sol: "0.5" },
];

test("bakers join through the entry panel, with and without Turbo", async ({ page }) => {
  test.setTimeout(900_000);
  for (const [i, p] of PLAN.entries())
    await step(J, `${p.who} ${p.side} ${p.sol} SOL${p.turbo ? " with Turbo" : ""} on the ${p.campaign}`, () =>
      enter(page, p, i < 3),
    );
  for (const name of ["loaf", "batch", "bakery", "kolLoaf"])
    if (state()[name]) await vaultBooks(state()[name].address, `${name} after the entries`);
});

test("a voucher loaded by its authority, spent with Pay with a voucher", async ({ page }) => {
  test.setTimeout(600_000);
  const loaf = state().loaf;
  const baker = addr("baker-voucher");
  await step(J, "voucher_load: 0.5 SOL for baker-voucher (SDK, the voucher authority)", async () => {
    const loader = await signer("voucher-authority");
    const ix = await B.buildVoucherLoad({ loader, baker: baker as never, lamports: SOL / 2n, nonce: 1n });
    expectOk(await act("voucher-authority", [ix]), "voucher_load");
    remember("voucher", { address: await voucherAddress(baker as never, 1n), baker });
  });
  // Sprint 36 lane s36f1: through the site only. The relay now carries the voucher list (F1), so no SDK fallback: a
  // voucher the page does not offer is a failure of this journey.
  await step(J, "Pay with a voucher on the Loaf, NO (the site, through the relay)", async () => {
    const w = await openAs(page, "baker-voucher", J, `/c/${loaf.id}`);
    await connect(page, entryPanel(page));
    const box = page.getByTestId("voucher-entry");
    await expect(box).toBeVisible({ timeout: 30_000 });
    await expect(box.getByRole("heading", { name: "Pay with a voucher" })).toBeVisible();
    await expect(box.getByLabel("Voucher")).toContainText("0.5");
    // The voucher box sits under the entry panel in the sticky side column, below a 900 px window's fold, where the
    // page cannot scroll it into view: a taller window for this act, then the window as it was.
    const size = page.viewportSize();
    await page.setViewportSize({ width: size?.width ?? 1440, height: 2_000 });
    try {
      const no = box.getByRole("radio", { name: "NO" });
      await no.check();
      await expect(no).toBeChecked();
      await shoot(page, J, "voucher offered", { resize: false });
      await actSheet(page, w, /Review the entry on NO/, box);
    } finally {
      if (size) await page.setViewportSize(size);
    }
    await shoot(page, J, "voucher spent");
    const meta = await metaOf(w.sent.at(-1)!);
    const rents = await rentsOf(meta.created, "voucher join");
    money({
      campaign: loaf.address,
      what: "voucher join: the baker pays only rents + fee",
      want: rents + meta.fee,
      got: -meta.delta(baker),
    });
    const c = (await readCampaign(loaf.address))!;
    if (c.voucherNo !== SOL / 2n) throw new Error(`the Loaf's voucher NO is ${c.voucherNo}, not the voucher's 0.5 SOL`);
    await vaultBooks(loaf.address, "Loaf after the voucher");
    remember("voucherSpent", true);
    return `voucher NO ${c.voucherNo} lamports, through the site`;
  });
  record(J, "journey ran", "works");
});

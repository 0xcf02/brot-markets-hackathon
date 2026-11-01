/**
 * Purpose: one opening through the creation box (Sprint 36 lane s36b): a burn question (`SupplyAtMost`) on a fresh local
 *          mint, from a prefill link (`/open?t=supply-burn&account=…&target=…&days=1`), the wallet connected in the box,
 *          a tier picked (or a Levain credit), the review, the signature, the "live" receipt and the campaign page; each
 *          state photographed. Then the money of the landed opening: the creator's debit equals the stored charge, the
 *          created accounts' rents and the fee, and the vault equals its books.
 * Version: 0.1.0
 * Sprint:  36 (pre-beta verification), lane s36b
 */
import { expect, type Page } from "@playwright/test";
import type { Address } from "@solana/kit";
import { campaignAddress } from "@brot/sdk/read";

import { addr, newMint } from "./kit";
import { money, readCampaign, rentsOf, vaultBooks } from "./money";
import { shoot } from "./shoot";
import { actSheet, box, connect, idInSheet, metaOf, openAs, reviewOpening, sheet } from "./ui";

export const SUPPLY = 1_000_000_000_000_000n;
export const TARGET = SUPPLY / 2n;
export type Opened = { id: string; address: string; mint: string; signature: string; tier: string };

export async function openBurn(
  page: Page,
  journey: string,
  who: string,
  tier: "Loaf" | "Batch" | "Bakery",
  o: { credit?: boolean; label?: string; usdc?: boolean } = {},
): Promise<Opened> {
  const label = o.label ?? `${tier}${o.credit ? " (credit)" : ""}`;
  const mint = await newMint(SUPPLY);
  const w = await openAs(page, who, journey, `/open?t=supply-burn&account=${mint}&target=${TARGET}&days=1`);
  await expect(box(page)).toBeVisible();
  await connect(page, box(page));
  await page.locator(`label[data-tier="${tier}"]`).click();
  if (o.credit) await page.getByTestId("credit-toggle").locator("input").check();
  if (o.usdc) await box(page).getByRole("radio", { name: "USDC" }).check({ force: true });
  await page.waitForTimeout(1_500);
  await shoot(page, journey, `${label}: the box filled`);
  let id: string;
  let address: string;
  if (o.credit) {
    const signature = await actSheet(page, w, "Open with the credit", box(page));
    const created = (await metaOf(signature)).created;
    const found = await Promise.all(
      created.map(async (a) => ({ a: a.address, c: await readCampaign(a.address).catch(() => null) })),
    );
    const hit = found.find((x) => x.c)!;
    [id, address] = [String(hit.c!.id), hit.a];
    await shoot(page, journey, `${label}: opened`);
  } else {
    await reviewOpening(page);
    id = await idInSheet(page);
    await shoot(page, journey, `${label}: the review`);
    await sheet(page)
      .getByRole("button", { name: /^Sign( in wallet)?$/ })
      .first()
      .click({ force: true });
    await expect(sheet(page).getByRole("heading", { name: /Opened\. Your campaign is live\./ })).toBeVisible({
      timeout: 60_000,
    });
    await shoot(page, journey, `${label}: opened`);
    address = await campaignAddress(BigInt(id));
  }
  const signature = w.sent.at(-1)!;
  await page.goto(`/c/${id}`);
  await page.waitForTimeout(4_000);
  await shoot(page, journey, `${label}: the campaign page`);
  if (!o.usdc) await checkOpening(address, signature, addr(who), label);
  return { id, address, mint, signature, tier };
}

/** The creator's debit = the stored charge + each created account's rent + the network fee; the vault = its books. */
export async function checkOpening(address: Address | string, signature: string, creator: string, label: string) {
  const meta = await metaOf(signature);
  const c = (await readCampaign(address))!;
  const rents = await rentsOf(meta.created, `${label} opening`);
  money({
    campaign: address,
    what: `${label}: the creator's debit = charge ${c.openingPaidLamports} + rents + fee ${meta.fee}`,
    want: c.openingPaidLamports + rents + meta.fee,
    got: -meta.delta(creator),
  });
  money({
    campaign: address,
    what: `${label}: prize + opening fee = the charge`,
    want: c.openingPaidLamports,
    got: c.prizeLamports + c.openingFeeLamports,
  });
  await vaultBooks(address, `${label} after opening`);
}

/**
 * Purpose: the site's controls as the v5 pass drives them (Sprint 36 lane s36b), by role and visible name as a person
 *          finds them: a page opened with a run key's wallet and the off-machine guard, the wallet connected through a
 *          "Connect" button, the panel's sign-in, the creation box (a burn question from a link, a tier, the review and
 *          the signature), the entry panel (a side, an amount, Turbo, the review and the signature), and the landed
 *          transaction's meta read back by its signature.
 * Version: 0.1.0
 * Sprint:  36 (pre-beta verification), lane s36b
 */
import { expect, type Locator, type Page } from "@playwright/test";

import { guard } from "./guard";
import { current, rpc } from "./kit";
import { pickWallet, withWallet, type Wallet } from "./wallet-side";

export const sheet = (page: Page) => page.getByRole("dialog").last();
export const box = (page: Page) => page.getByTestId("open-box");
export const entryPanel = (page: Page) => page.locator("section[aria-labelledby='entry-title']");

/** A page with the wallet of key `name` and the guard, at `path`. */
export async function openAs(page: Page, name: string, journey: string, path: string): Promise<Wallet> {
  await guard(page, journey);
  current.page = page;
  const w = await withWallet(page, name);
  await page.goto(path);
  await page.waitForLoadState("load");
  return w;
}

/** Connects through the first "Connect" button inside `scope` (or the top bar's). */
export async function connect(page: Page, scope?: Locator) {
  const button = (scope ?? page.locator("header")).getByRole("button", { name: /^Connect/ }).first();
  // The wallet adapter reconnects the wallet chosen before: then there is nothing to click.
  const shown = await button.waitFor({ state: "visible", timeout: 4_000 }).then(
    () => true,
    () => false,
  );
  if (!shown) return;
  await button.click();
  await pickWallet(page);
  await page.waitForTimeout(1_500);
}

/** The team panel's sign-in with the connected wallet (a team key, or the admin). */
export async function adminSignIn(page: Page) {
  await page.goto("/admin/sign-in");
  await page.waitForLoadState("load");
  const connectButton = page.getByRole("button", { name: /Connect a team wallet|^Connect/ }).first();
  if (await connectButton.isVisible().catch(() => false)) {
    await connectButton.click();
    await pickWallet(page);
  }
  await page.getByRole("button", { name: /^Sign in with/ }).click({ force: true });
  await page.waitForURL(/\/admin(\/?$|\?|\/(?!sign-in))/, { timeout: 30_000 });
  await connect(page);
}

/** "Review and sign" in the box, through the recent-opening guard, up to the summary. */
export async function reviewOpening(page: Page) {
  await box(page)
    .getByRole("button", { name: /Review and sign|Open with a Levain credit/ })
    .first()
    .click({ force: true });
  const s = sheet(page);
  const summary = s.getByRole("heading", { name: "Check before you sign" });
  const recent = s.getByRole("heading", { name: "You opened a campaign recently" });
  const unknown = s.getByRole("heading", { name: "Couldn't check this wallet's recent openings" });
  await expect(recent.or(unknown).or(summary)).toBeVisible();
  if (await recent.isVisible())
    await s.getByRole("button", { name: "Open a new one", exact: true }).click({ force: true });
  else if (await unknown.isVisible())
    await s.getByRole("button", { name: "Open a new one anyway" }).click({ force: true });
  await expect(summary).toBeVisible();
}

/** The campaign id the summary names ("Open campaign #<id> on …"). */
export async function idInSheet(page: Page): Promise<string> {
  const text = await sheet(page)
    .getByText(/campaign #\d+/)
    .first()
    .innerText();
  return (/#(\d+)/.exec(text) as RegExpExecArray)[1]!;
}

/** Picks a side and an amount in the entry panel, with Turbo when asked. */
export async function chooseEntry(page: Page, side: "YES" | "NO", amount: string, turbo = false) {
  const p = entryPanel(page);
  await p
    .getByRole("button", { name: new RegExp(`^${side}`) })
    .first()
    .click({ force: true });
  await p
    .getByLabel(/^Amount/)
    .first()
    .fill(amount);
  if (turbo) await p.getByRole("checkbox", { name: /Turbo/ }).first().check();
}

/** "Review entry", then the sheet's sign button ("Sign … in wallet"), then the receipt. */
export async function signEntry(page: Page) {
  await entryPanel(page).getByRole("button", { name: "Review entry" }).click({ force: true });
  await expect(sheet(page).getByRole("heading", { name: "Check before you sign" })).toBeVisible();
}
export async function confirmEntry(page: Page) {
  await sheet(page)
    .getByRole("button", { name: /^Sign .* in wallet$/ })
    .click({ force: true });
  await expect(sheet(page).getByRole("heading", { name: "You're in" })).toBeVisible({ timeout: 60_000 });
}

/** An act sheet (`label`), "Sign with the wallet", then the wallet's new signature, landed; returns it. */
export async function actSheet(page: Page, w: Wallet, label: string | RegExp, scope?: Locator): Promise<string> {
  const before = w.sent.length;
  await (scope ?? page).getByRole("button", { name: label }).first().click({ force: true });
  await page.getByRole("button", { name: "Sign with the wallet" }).click({ force: true });
  for (let i = 0; i < 120 && w.sent.length === before; i++) await page.waitForTimeout(500);
  if (w.sent.length === before) throw new Error(`no signature after "${label}"`);
  const meta = await metaOf(w.sent.at(-1)!);
  if (meta.err) throw new Error(`the transaction failed: ${JSON.stringify(meta.err)}`);
  return w.sent.at(-1)!;
}

export type Meta = {
  created: { address: string; lamports: bigint }[];
  fee: bigint;
  delta: (address: string) => bigint;
  err: unknown;
  logs: string[];
};
/** A landed transaction's fee and each account's lamport change (post − pre), from its meta. */
export async function metaOf(signature: string): Promise<Meta> {
  let tx: any = null;
  for (let i = 0; i < 40 && !tx; i++) {
    tx = await rpc.call("getTransaction", [
      signature,
      { encoding: "json", commitment: "confirmed", maxSupportedTransactionVersion: 0 },
    ]);
    if (!tx) await new Promise((done) => setTimeout(done, 500));
  }
  if (!tx) throw new Error(`transaction ${signature} not found`);
  const keys: string[] = [
    ...tx.transaction.message.accountKeys,
    ...(tx.meta.loadedAddresses?.writable ?? []),
    ...(tx.meta.loadedAddresses?.readonly ?? []),
  ];
  const pre: number[] = tx.meta.preBalances;
  const post: number[] = tx.meta.postBalances;
  return {
    created: keys
      .map((address, i) => ({ address, pre: pre[i] ?? 0, lamports: BigInt(post[i] ?? 0) }))
      .filter((a) => a.pre === 0 && a.lamports > 0n),
    fee: BigInt(tx.meta.fee),
    err: tx.meta.err,
    logs: tx.meta.logMessages ?? [],
    delta: (a: string) => {
      const i = keys.indexOf(a);
      return i < 0 ? 0n : BigInt(tx.meta.postBalances[i]) - BigInt(tx.meta.preBalances[i]);
    },
  };
}

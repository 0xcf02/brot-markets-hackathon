/**
 * Purpose: what the v5 pass's journeys share (Sprint 36 lane s36b): the run in use (`~/.cache/bt-qa/current`), its
 *          world (world.json: every public address, the mode, the USDC mint), its keys as signers, the surfnet's RPC and
 *          clock, a time travel, a mint written in place (a question's account, a burn), an SDK act sent with a run key,
 *          the pass's shared state between journey files, and the result lines the report is written from
 *          (`results.jsonl`: journey, step, works / fails / differs, a note and the evidence).
 * Version: 0.1.0
 * Sprint:  36 (pre-beta verification), lane s36b
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import { generateKeyPairSigner, type Instruction, type KeyPairSigner } from "@solana/kit";
import { SPL_TOKEN_PROGRAM_ID } from "@brot/sdk/read";

import { mintBytes } from "../../scripts/e2e-v5/mint";
import { RPC_URL } from "../../scripts/e2e-v5/ports";
import { loadKeypair } from "../../scripts/validator/keys";
import { clock, connect, rentFor, send, type Sent } from "../../scripts/validator/rpc";
import { setAccount } from "../../scripts/validator/surfnet";
import { refreshPrices } from "../../scripts/validator/world";

export const SOL = 1_000_000_000n;
export const QA = join(homedir(), ".cache", "bt-qa");
export const RUN = process.env.STACK_RUN ?? readFileSync(join(QA, "current"), "utf8").trim();
export const DIR = join(QA, RUN);
export const rpc = connect(RPC_URL);
mkdirSync(join(DIR, "failures"), { recursive: true });

type World = {
  mode: "off" | "on";
  keysDir: string;
  addresses: Record<string, string>;
  usdcMint: string | null;
  featuresEnabled: number;
  kindsEnabled: number;
};
export const world: World = JSON.parse(readFileSync(join(DIR, "world.json"), "utf8"));
export const on = world.mode === "on";
export const addr = (name: string) => world.addresses[name]!;

const signers = new Map<string, Promise<KeyPairSigner>>();
export function signer(name: string): Promise<KeyPairSigner> {
  if (!signers.has(name)) signers.set(name, loadKeypair(join(world.keysDir, `${name}.json`)));
  return signers.get(name)!;
}

export const now = async () => (await clock(rpc)).unixTimestamp;
/** Moves the surfnet's clock to `at` (Unix seconds); the stack re-stamps the prices within 10 s. */
export async function travel(at: bigint) {
  await rpc.call("surfnet_timeTravel", [{ absoluteTimestamp: Number(at) * 1000 }]);
  await refreshPrices(rpc); // at once: a service reading the price right after the jump must not find it stale
  await new Promise((done) => setTimeout(done, 12_000));
}

/** A fresh mint of `supply` (no mint authority) at a new address: a burn question's account. */
export async function newMint(supply: bigint): Promise<string> {
  const at = (await generateKeyPairSigner()).address;
  await writeSupply(at, supply);
  return at;
}
export async function writeSupply(at: string, supply: bigint) {
  await setAccount(rpc, at, { lamports: await rentFor(rpc, 82), data: mintBytes(supply), owner: SPL_TOKEN_PROGRAM_ID });
}

/** An SDK act signed by the run key `name` (it pays), sent to the surfnet. */
export async function act(name: string, ixs: Instruction[]): Promise<Sent> {
  return send(rpc, await signer(name), ixs);
}

const stateFile = join(DIR, "pass-state.json");
export const state = (): Record<string, any> =>
  existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, "utf8")) : {};
export function remember(key: string, value: unknown) {
  writeFileSync(stateFile, JSON.stringify({ ...state(), [key]: value }, null, 2));
}

export type Verdict = "works" | "fails" | "differs" | "not-run";
/** One line of the report: a journey's step and what was seen. */
export function record(journey: string, step: string, verdict: Verdict, note = "", evidence: string[] = []) {
  const line = { at: new Date().toISOString(), mode: world.mode, journey, step, verdict, note, evidence };
  appendFileSync(join(DIR, "results.jsonl"), `${JSON.stringify(line)}\n`);
}

/** The page a journey drives now (set by ui.ts's openAs), photographed when a step fails. */
export const current: { page: { screenshot(o: { path: string }): Promise<unknown>; url(): string } | null } = {
  page: null,
};
let failures = 0;
const plain = (text: string) => text.replace(/\u001b\[[0-9;]*m/g, "");

/** Runs `step`; a thrown error becomes a `fails` line with its message and a screenshot, and the journey goes on. */
export async function step(journey: string, name: string, body: () => Promise<string | void>, evidence: string[] = []) {
  try {
    const note = await body();
    record(journey, name, "works", note ?? "", evidence);
    return true;
  } catch (error) {
    const message = plain(error instanceof Error ? error.message : String(error))
      .replace(/\s+/g, " ")
      .slice(0, 500);
    const shot = join("failures", `${world.mode}-${++failures}.png`);
    const where = current.page ? `${current.page.url().replace(/^https?:\/\/[^/]+/, "")}` : "";
    await current.page?.screenshot({ path: join(DIR, shot) }).catch(() => undefined);
    record(journey, name, "fails", `${message}${where ? ` (at ${where})` : ""}`, current.page ? [shot] : []);
    return false;
  }
}

/** The keeper's mode: "resolve" (KEEPER_SETTLE=off) or "settle"; waits until the stack applied it. */
export async function keeperMode(mode: "resolve" | "settle") {
  writeFileSync(join(DIR, "keeper-mode"), `${mode}\n`);
  for (let i = 0; i < 60; i++) {
    const applied = join(DIR, "keeper-mode.applied");
    if (existsSync(applied) && readFileSync(applied, "utf8").trim() === mode) return;
    await new Promise((done) => setTimeout(done, 1_000));
  }
  throw new Error(`the keeper did not switch to ${mode}`);
}

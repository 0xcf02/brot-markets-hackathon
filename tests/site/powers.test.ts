/**
 * Purpose: the powers table (BR-41, Sprint 13 DoD): content/powers.md is published on /record with who holds each key
 *          and the limit of each power (P4 §4.2), every role it checks names its base58 addresses (the team key on one
 *          row per key), nothing in it becomes HTML, and the page's live check reads the same roles from the program
 *          (ProgramData's upgrade authority; the v5 config's admin, fee recipient, team keys and three role keys)
 *          through an RPC, here the program in LiteSVM. Since the security hardening the page describes v5: its program
 *          is the SDK's, and its admin, team and voucher authority are the ones the v5 install's own settings name.
 *          Filter: `bun test tests/ -t "powers table"`.
 * Version: 0.3.0 (v5: the role keys, several team keys, every v5 instruction mapped, powers-rows.ts; 0.2.6, Sprint 28)
 * Sprint:  13 (site: ranking, notices and copy); 23; 26; 28; security hardening, 2026-11-17
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { createSolanaRpc } from "@solana/kit";

import { PROGRAM_ID } from "@brot/sdk/read";
import { parseMarkdown, publishedKeys } from "../../app/features/record/markdown";
import { loadPowers, parsePowers, ROLES } from "../../app/features/record/load-powers";
import { rolesWorld, type RolesWorld } from "../brot/free-openings";
import { startFakeChain, type FakeChain } from "./fake-chain";
import { PENDING, ROW } from "./powers-rows";

const ROOT = `${import.meta.dir}/../..`;
const site = (path: string) => `${ROOT}/app/${path}`;
let html = "";
let readKeys: (rpc: unknown) => Promise<Record<string, string[]>>;
let sameKeys: (published: string[], chain: string[] | undefined) => boolean;
let w: RolesWorld;
let chain: FakeChain;

beforeAll(async () => {
  const react = await import(site("node_modules/react/index.js"));
  const server = await import(site("node_modules/react-dom/server.node.js"));
  const { PowersView } = await import(site("features/record/powers-view.tsx"));
  html = server.renderToStaticMarkup(react.createElement(PowersView, { blocks: loadPowers().blocks }));
  ({ readKeys, sameKeys } = await import(site("features/record/live-keys.tsx")));
  w = await rolesWorld();
  chain = startFakeChain(w);
});
afterAll(() => chain.close());

/** `NAME=value` from a deploy settings file. */
const setting = (file: string, name: string) =>
  readFileSync(`${ROOT}/${file}`, "utf8").match(new RegExp(`^${name}=(.*)$`, "m"))?.[1] ?? "";

describe("powers table", () => {
  test("content/powers.md names an address for every role and a limit for every power", () => {
    const { keys, blocks } = loadPowers();
    expect(Object.keys(keys)).toEqual([...ROLES]);
    expect(keys["Team key"]).toHaveLength(3);
    const powers = blocks.find((b) => b.kind === "table" && b.head[0] === "Power");
    expect(powers?.kind).toBe("table");
    const rows = powers?.kind === "table" ? powers.rows : [];
    for (const power of ["Replace the program", "Pause new entries and openings", "Move or take a baker's entry"])
      expect(rows.some((r) => r[0] === power)).toBe(true);
    for (const row of rows) expect(row[1].length).toBeGreaterThan(0);
    expect(rows.find((r) => r[0] === "Move or take a baker's entry")?.[1]).toBe("Nobody");
  });

  test("it describes v5: the SDK's program, and the keys the v5 install's own settings name", () => {
    const { keys, blocks } = loadPowers();
    const text = blocks.map((b) => (b.kind === "table" ? b.rows.flat().join(" ") : b.text)).join("\n");
    expect(text).toContain(`Program: \`${PROGRAM_ID}\`, on Solana devnet.`);
    for (const old of ["5Rx8o5c5frxqF17mZwvTFg36ZcW5xU12ePojqDbj9n8o", "6N7rUnJ88yyBiZmGEn3DjyyX9AEtmwzXNGUsps2A4wcq"])
      expect(text).not.toContain(old);
    // The panel's list is the admin and the team keys (deploy/vps/v5-staging/site-build.conf).
    const panel = setting("deploy/vps/v5-staging/site-build.conf", "NEXT_PUBLIC_ADMIN_WALLETS").split(",");
    expect([...keys.Admin, ...keys["Team key"]].sort()).toEqual(panel.sort());
    const voucher = setting("deploy/vps/v5-staging/env/ledger.env.example", "LEDGER_VOUCHER_AUTHORITY");
    expect(keys["Voucher authority"]).toEqual([voucher]);
    // One key, one power: no address holds two roles.
    const all = Object.values(keys).flat();
    expect(new Set(all).size).toBe(all.length);
  });

  test("every instruction that acts on the program has its row; a new one fails here until the table names it", () => {
    const dir = `${ROOT}/programs/brot-markets/src/instructions`;
    // Every folder of instructions, so a new folder fails here too until its files are mapped or pending.
    const folders = readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name);
    expect(folders.sort()).toEqual([
      "admin",
      "cakes",
      "campaigns",
      "credits",
      "entries",
      "fornada",
      "pool_window",
      "pots",
      "prizes",
      "referral",
      "resolution",
      "settlement",
      "vouchers",
    ]);
    const files = folders.flatMap((folder) =>
      [...new Bun.Glob("*.rs").scanSync({ cwd: `${dir}/${folder}` })]
        .filter((f) => f !== "mod.rs")
        .map((f) => `${folder}/${f.replace(/\.rs$/, "")}`),
    );
    expect(files.filter((f) => !(f in ROW) && !PENDING.includes(f))).toEqual([]);
    expect(Object.keys(ROW).filter((f) => !files.includes(f))).toEqual([]);
    expect(PENDING.filter((f) => !files.includes(f) || f in ROW)).toEqual([]);
    const { blocks } = loadPowers();
    const table = blocks.find((b) => b.kind === "table" && b.head[0] === "Power");
    const powers = table?.kind === "table" ? table.rows.map((r) => r[0]) : [];
    const named = new Set(Object.values(ROW).filter((r): r is string => r !== null));
    for (const row of named) expect(`${row}: ${powers.includes(row)}`).toBe(`${row}: true`);
    // Every row of the table is a power some instruction has, but the one nobody has.
    expect(powers.filter((p) => !named.has(p))).toEqual(["Move or take a baker's entry"]);
  });

  test("the page draws it as text, with each key linked to the explorer and no HTML from the file", () => {
    expect(html).toContain("Who can do what");
    expect(html).toContain("Replace the program");
    expect(html).toContain("explorer.solana.com/address/HuYbVUJHyXGDJk3C4ciBF7TLSn2rN5KthuotnLobeEZv");
    expect(html).toContain("explorer.solana.com/address/6RQ6BrByCa3YXTYHg4hGZx2tKNAGZUjUd7pPfBHfoEqt");
    const sneaky = parseMarkdown("# T\n\nA <script>alert(1)</script> line with `code`.\n");
    expect(sneaky).toEqual([
      { kind: "h1", text: "T" },
      { kind: "p", text: "A <script>alert(1)</script> line with `code`." },
    ]);
    expect(html).not.toContain("<script");
  });

  test("a keys table that lost a role's address fails the build; a role on several rows keeps each", () => {
    const text = "| Role | Address |\n| --- | --- |\n| Admin | `nope` |\n| Team key | `a` |\n| Team key | `b` |\n";
    expect(publishedKeys(parseMarkdown(text))).toEqual({ Admin: ["nope"], "Team key": ["a", "b"] });
    expect(() => parsePowers(text)).toThrow("no address for Upgrade authority");
  });

  test("the live check reads each role from the program's v5 config", async () => {
    const keys = await readKeys(createSolanaRpc(chain.url));
    expect(keys["Upgrade authority"]).toEqual([w.upgradeAuthority.address]);
    expect(keys.Admin).toEqual([w.admin.address]);
    // The opening world names two team keys, so a team key's house opening has a judge left (2026-10-26).
    expect(keys["Team key"]).toHaveLength(2);
    expect(keys["Team key"]).toContain(w.team.address);
    expect(keys["Fee recipient"]).toHaveLength(1);
    expect(keys["Credits authority"]).toEqual([w.authority.address]);
    expect(keys["House opener"]).toEqual([w.opener.address]);
    expect(keys["Voucher authority"]).toEqual([]); // named by no key: none
    expect(Object.keys(keys)).toEqual([...ROLES]);
  });

  test("a role matches when the chain holds the same keys, in any order, and no other", () => {
    expect(sameKeys(["a", "b", "c"], ["c", "a", "b"])).toBe(true);
    expect(sameKeys(["a", "b", "c"], ["a", "b"])).toBe(false);
    expect(sameKeys(["a", "b"], ["a", "a"])).toBe(false);
    expect(sameKeys(["a"], ["b"])).toBe(false);
    expect(sameKeys(["a"], [])).toBe(false);
    expect(sameKeys(["a"], undefined)).toBe(false);
  });
});

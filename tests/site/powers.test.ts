/**
 * Purpose: the powers table (BR-41, Sprint 13 DoD): content/powers.md is published on /record with who holds each key
 *          and the limit of each power (P4 §4.2), its four roles each name a base58 address, nothing in it becomes HTML,
 *          and the page's live check reads the same roles from the program (ProgramData's upgrade authority, the
 *          config's admin, fee recipient and team keys) through an RPC, here the program in LiteSVM.
 *          Filter: `bun test tests/ -t "powers table"`.
 * Version: 0.2.6 (Sprint 28: the Turbo's settlement helpers mapped; 0.2.5, Sprint 26: the prize helpers; 0.2.4, Sprint
 *          27: the join helpers; 0.2.3: every folder walked)
 * Sprint:  13 (site: ranking, notices and copy); 23; 26; 28
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { createSolanaRpc } from "@solana/kit";

import { parseMarkdown, publishedKeys } from "../../app/features/record/markdown";
import { loadPowers, parsePowers, ROLES } from "../../app/features/record/load-powers";
import { openingWorld, type OpeningWorld } from "../brot/opening";
import { startFakeChain, type FakeChain } from "./fake-chain";

const site = (path: string) => `${import.meta.dir}/../../app/${path}`;
let html = "";
let readKeys: (rpc: unknown) => Promise<Record<string, string[]>>;
let w: OpeningWorld;
let chain: FakeChain;

beforeAll(async () => {
  const react = await import(site("node_modules/react/index.js"));
  const server = await import(site("node_modules/react-dom/server.node.js"));
  const { PowersView } = await import(site("features/record/powers-view.tsx"));
  html = server.renderToStaticMarkup(react.createElement(PowersView, { blocks: loadPowers().blocks }));
  readKeys = (await import(site("features/record/live-keys.tsx"))).readKeys;
  w = await openingWorld();
  chain = startFakeChain(w);
});
afterAll(() => chain.close());

describe("powers table", () => {
  test("content/powers.md names an address for every role and a limit for every power", () => {
    const { keys, blocks } = loadPowers();
    expect(Object.keys(keys)).toEqual([...ROLES]);
    const powers = blocks.find((b) => b.kind === "table" && b.head[0] === "Power");
    expect(powers?.kind).toBe("table");
    const rows = powers?.kind === "table" ? powers.rows : [];
    for (const power of ["Replace the program", "Pause new entries and openings", "Move or take a baker's entry"])
      expect(rows.some((r) => r[0] === power)).toBe(true);
    for (const row of rows) expect(row[1].length).toBeGreaterThan(0);
    expect(rows.find((r) => r[0] === "Move or take a baker's entry")?.[1]).toBe("Nobody");
  });

  test("every instruction that acts on the program has its row; a new one fails here until the table names it", () => {
    // Each instruction file under these folders, mapped to the row that says who may call it; helpers map to null.
    const ROW: Record<string, string | null> = {
      "admin/accept_admin": "Change the team keys, the fee recipient or the admin",
      "admin/transfer_admin": "Change the team keys, the fee recipient or the admin",
      "admin/set_team": "Change the team keys, the fee recipient or the admin",
      "admin/set_fee_recipient": "Change the team keys, the fee recipient or the admin",
      "admin/set_creation_params": "Change the creation parameters",
      "admin/pause_entries": "Pause new entries and openings",
      "admin/resume_entries": "Resume after a pause",
      "admin/initialize_config": "Replace the program", // once, by the upgrade authority, at deploy
      "admin/shared": null,
      "campaigns/open_campaign": "Open a campaign, paying",
      "resolution/resolve_campaign": "Resolve, settle and pay",
      "resolution/team_confirm_result": "Confirm a result in review",
      "resolution/team_void_campaign": "Record the cause of an automatic void",
      "resolution/team_open_contest": "Open a contest",
      "resolution/team_shared": null,
      "resolution/void_reason": null,
      "resolution/window": null,
      "settlement/tally_late_joins": "Resolve, settle and pay",
      "settlement/finalize_campaign": "Resolve, settle and pay",
      "settlement/settle_entry": "Resolve, settle and pay",
      "settlement/settle_creator_share": "Resolve, settle and pay",
      "settlement/settle_prize": "Resolve, settle and pay",
      "settlement/collect_fee": "Resolve, settle and pay",
      "settlement/close_campaign": "Resolve, settle and pay",
      "settlement/sweep_fees": "Move Brot's fees",
      "settlement/bookkeeping": null,
      // Sprint 24: the question marker's close, a helper of close_campaign (no power of its own).
      "settlement/close_question": null,
      // Sprint 16, the pre-freeze review's F4: the payout cap every paying instruction asserts (a helper, no power).
      "settlement/payout_cap": null,
      // Sprint 16, the third review's S-8: the one-sided and refund payout rules settle_entry asserts (a helper).
      "settlement/entry_books": null,
      "settlement/rules": null,
      "settlement/snapshot": null,
      // Sprint 27: where a refunded voucher's principal goes, a helper of settle_entry (no power of its own).
      "settlement/voucher_split": null,
      // Sprint 28: the Turbo pool at settlement and its checks, and the tally's late sums (helpers, no power).
      "settlement/turbo": null,
      "settlement/turbo_books": null,
      "settlement/late_sums": null,
      "prizes/prize_account": null, // Sprint 26: an added prize's account and its rules, helpers (no power)
      // Sprint 30: the Fornada's legs and shared counters, helpers of its five instructions (no power of their own).
      "fornada/legs": null,
      "fornada/shared": null,
      "fornada/rollover": null,
      "fornada/stakes": null,
      "prizes/rules": null,
      // The scaffold of Sprints 14–15 (2026-10-13): any wallet, and the program chooses every result and destination.
      "resolution/reread_campaign": "Resolve, settle and pay",
      "settlement/settle_sealed_fee": "Resolve, settle and pay",
      // Sprint 14, lane L14B: the admin's decision at a contest's second stage (a new row: the founders' review).
      "resolution/admin_decide_contest": "Decide a contest at its second stage",
      "resolution/contest_decision": null,
      "resolution/contest_reread": null,
      "resolution/contest_rules": null,
      // Sprint 23: the v2 config's section setters, the admin's alone, for new campaigns only. content/powers.md keeps
      // the v1 program's rows, which the site serves until the cutover, and states these setters' limits in its own
      // section; the v5 table (V5-PROGRAM-SPEC section 10) replaces both then (session log 2026-10-25, Sprint 23).
      "admin/set_tiers": "Change the creation parameters",
      "admin/set_schedule": "Change the creation parameters",
      "admin/set_limits": "Change the creation parameters",
      "admin/set_roles": "Change the creation parameters",
      "admin/set_switches": "Change the creation parameters",
      "admin/set_kind_params": "Change the creation parameters",
      // Sprint 23's scaffold review: every folder is walked. A wallet's own entry and its referral link are not a power
      // over the program (the table's "Move or take a baker's entry" row says nobody else moves them): mapped to null
      // with the folders' helpers.
      "entries/join_campaign": null,
      "entries/sponsor_join_campaign": null,
      "referral/link_referrer": null,
      ...Object.fromEntries(
        ["entry_account", "join_core", "join_lock", "join_record", "join_rules", "join_slots", "join_tally"]
          .concat(["sealed_charge", "sealed_fee_account"])
          // Sprint 27: a join's price and its effects, helpers of the joins.
          .concat(["join_price", "join_effects"])
          .map((f) => [`entries/${f}`, null]),
      ),
      "referral/rules": null,
      // Sprint 29: USDC's and the co-creator's helpers, moved code and token moves, no instruction of their own.
      "entries/join_tokens": null,
      "entries/join_books": null,
      "prizes/add_read": null,
      "settlement/sealed_tokens": null,
      "settlement/reserve": null,
      "settlement/sweep_tokens": null,
      "settlement/share_parts": null,
      "settlement/entry_read": null,
      "settlement/close_tokens": null,
      "vouchers/voucher_tokens": null,
      // Sprint 29b: any wallet pays an escrow out, to its recipient's own ATA; it chooses no amount or destination.
      "settlement/escrow_release": "Resolve, settle and pay",
      // Sprint 43: any wallet copies a pool's closed record entries into Brot's window account, and closes it once the
      // campaign is settled, its rent to whoever paid it; it chooses no value, amount or destination.
      "pool_window/track_pool_window": "Resolve, settle and pay",
      "pool_window/close_pool_window": "Resolve, settle and pay",
      "pool_window/window_state": null,
      // Sprint 44: the formats section's setter, the admin's alone, for questions opened after, filed as Sprint 23's six
      // section setters are (lane qw confirmed it against the page: the admin, future openings only, bounds in code);
      // the page's "next version" section names its two money powers since lane qw's fix round (the pot fee cap, 1%
      // to 5%, and the Pyth-failure switch). Its devnet `ConfigChanged` snapshot and the expansion's argument layouts
      // are helpers.
      "admin/set_formats": "Change the creation parameters",
      "admin/formats_event": null,
      "cakes/arguments": null,
      // Sprint 47: the Cake's helpers (its content, subjects, records by source, outcome, the creation's writes).
      "cakes/content": null,
      "cakes/create_write": null,
      // Sprint 47's fix round: the content's fields, out of `shape.rs`.
      "cakes/fields": null,
      "cakes/outcome": null,
      "cakes/record_sources": null,
      "cakes/shape": null,
      "cakes/subjects": null,
      "pots/arguments": null,
      // Sprint 49: the pot's helpers (its content and shape, the opening's steps, the join's rules and effects, the
      // review's finality and the re-read's pages) and its Cake's half: no instruction of their own.
      "pots/content": null,
      "pots/finality": null,
      "pots/join_accounts": null,
      "pots/join_core": null,
      "pots/join_effects": null,
      "pots/join_limits": null,
      "pots/join_slots": null,
      "pots/opening": null,
      "pots/opening_parts": null,
      "pots/opening_rules": null,
      "pots/opening_write": null,
      "pots/opening_event": null,
      "pots/reread_rules": null,
      "pots/opening_level": null,
      "cakes/record_clock": null,
      // Sprint 50: the settlement's helpers (tally, snapshot, payments, close); their instructions are the program's own.
      "pots/entry_pay": null,
      "pots/finalize_rules": null,
      "pots/prize_books": null,
      "pots/settle_books": null,
      "pots/settle_common": null,
      "pots/settle_pay": null,
      "pots/settle_route": null,
      "pots/tally_join": null,
      "pots/tally_sums": null,
      "pots/shape": null,
      // Sprint 50's fix round and question 68: the payment bounds, and the stamp question's shape, record and verdict.
      "pots/entry_bounds": null,
      "pots/entry_turbo_bounds": null,
      "pots/pot_cap": null,
      "pots/shape_stamps": null,
      "cakes/record_stamp": null,
      "cakes/pot_stamp": null,
      "cakes/pot_half": null,
      "cakes/pot_outcome": null,
      // Sprint 51: the four formats' modules, all helpers of `cake_record`, `cake_resolve`, `pot_open`, `pot_join` and `pot_reread`
      // (no instruction of their own: each handler's row above says who may call it).
      "cakes/book": null,
      "cakes/record_touch": null,
      "cakes/record_new": null,
      "cakes/pot_race": null,
      "cakes/pot_when": null,
      "cakes/pot_new": null,
      "cakes/pot_count": null,
      "pots/shape_new": null,
      "pots/shape_values": null,
      "pots/opening_new": null,
      "pots/join_race": null,
      "pots/reread_race": null,
      "pots/opening_clock": null,
      // Sprint 52: the guess's modules, helpers of `pot_join`, `pot_open`, `cake_resolve`, `pot_tally`, `pot_guess_recount` and `pot_finalize`.
      "cakes/pot_guess": null,
      "pots/guess_pass": null,
      "pots/guess_settle": null,
      "pots/join_guess": null,
      "pots/shape_guess": null,
      "pots/tally_gate": null,
    };
    // A stub that refuses every call until its lane, which maps it above and names its power in content/powers.md (a
    // new row needs the founders).
    // Sprint 23's scaffold: the stubs of these folders, refused until their sprints (V5-PROGRAM-SPEC section 4.2); the
    // v5 powers table (section 10) names them when the site moves to v5.
    const PENDING: string[] = [
      "admin/set_usdc",
      "campaigns/open_with_credit",
      "campaigns/house_open_campaign",
      "campaigns/creator_cancel_campaign",
      "entries/seeder_join_campaign",
      "entries/join_with_voucher",
      ...["credits/credits_set", "credits/credits_close"],
      ...["prizes/sponsor_add_prize", "prizes/settle_sponsor_prize"],
      ...["vouchers/voucher_load", "vouchers/voucher_reclaim"],
      ...["fornada_create", "fornada_buy_ticket", "fornada_settle", "fornada_settle_ticket", "fornada_close"].map(
        (f) => `fornada/${f}`,
      ),
      // Sprint 44's scaffold: the question expansion's stubs (QUESTION-FORMATS-SPEC section 5.1), refused until their
      // sprints; the powers table names them when the site shows the new formats.
      "admin/set_ledger",
      "cakes/cake_create",
      "cakes/cake_record",
      "cakes/cake_release",
      "cakes/cake_resolve",
      "cakes/ledger_post",
      "pots/admin_pot_decide",
      "pots/house_pot_open",
      "pots/pot_add_prize",
      "pots/pot_close",
      "pots/pot_collect_fee",
      "pots/pot_creator_cancel",
      "pots/pot_finalize",
      "pots/pot_guess_recount",
      "pots/pot_join",
      "pots/pot_open",
      "pots/pot_reread",
      "pots/pot_settle_creator_share",
      "pots/pot_settle_entry",
      "pots/pot_settle_prize",
      "pots/pot_settle_sponsor_prize",
      "pots/pot_tally",
      "pots/pot_voucher_join",
      "pots/team_pot_confirm",
      "pots/team_pot_open_contest",
      "pots/team_pot_void",
    ];
    const dir = `${import.meta.dir}/../../programs/brot-markets/src/instructions`;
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
    expect(PENDING.filter((f) => !files.includes(f) || f in ROW)).toEqual([]);
    const { blocks } = loadPowers();
    const table = blocks.find((b) => b.kind === "table" && b.head[0] === "Power");
    const powers = table?.kind === "table" ? table.rows.map((r) => r[0]) : [];
    for (const row of new Set(Object.values(ROW).filter((r): r is string => r !== null)))
      expect(`${row}: ${powers.includes(row)}`).toBe(`${row}: true`);
    expect(powers).toContain("Open a campaign without paying");
    expect(powers).toContain("Move or take a baker's entry");
  });

  test("the page draws it as text, with each key linked to the explorer and no HTML from the file", () => {
    expect(html).toContain("Who can do what");
    expect(html).toContain("Replace the program");
    expect(html).toContain("explorer.solana.com/address/6N7rUnJ88yyBiZmGEn3DjyyX9AEtmwzXNGUsps2A4wcq");
    const sneaky = parseMarkdown("# T\n\nA <script>alert(1)</script> line with `code`.\n");
    expect(sneaky).toEqual([
      { kind: "h1", text: "T" },
      { kind: "p", text: "A <script>alert(1)</script> line with `code`." },
    ]);
    expect(html).not.toContain("<script");
  });

  test("a keys table that lost a role's address fails the build", () => {
    const text = "| Role | Address |\n| --- | --- |\n| Admin | `nope` |\n";
    expect(publishedKeys(parseMarkdown(text))).toEqual({ Admin: "nope" });
    expect(() => parsePowers(text)).toThrow("no address for Upgrade authority");
  });

  test("the live check reads each role from the program", async () => {
    const keys = await readKeys(createSolanaRpc(chain.url));
    expect(keys["Upgrade authority"]).toEqual([w.upgradeAuthority.address]);
    expect(keys.Admin).toEqual([w.admin.address]);
    // The opening world names two team keys, so a team key's house opening has a judge left (2026-10-26).
    expect(keys["Team key"]).toHaveLength(2);
    expect(keys["Team key"]).toContain(w.team.address);
    expect(keys["Fee recipient"]).toHaveLength(1);
  });
});

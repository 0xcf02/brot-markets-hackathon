/**
 * Purpose: the pot's components, rendered with their hooks stubbed (Sprint 50's fix round: the red team's H-2 and M-3, the
 *          coordinator's H1 and M11, the privacy review's L2): the creation box draws nothing while no shape is offered, never
 *          draws a shape that is not offered, and keeps its form editable after a refusal or a failure; the join panel draws a
 *          review only for the answer and the wallet it was prepared for, names the answer by its own text and offers "Join
 *          another answer" after a landing; and the three hooks that read the chain still go through the gate (`openPlan`,
 *          `listedOf`, `potReading`): there is no DOM renderer here, so their wiring is held by what each file calls. Needs no
 *          binary. Filter: `bun test tests/ -t "the pot's surfaces, rendered"`.
 * Version: 0.1.0
 * Sprint:  50 (lane qw, the fix round)
 */
import { describe, expect, mock, test } from "bun:test";
import { readFileSync } from "node:fs";

import { panelKey, reviewOf, type JoinFlow } from "../../app/features/pot/join-flow";

const site = (path: string) => `${import.meta.dir}/../../app/${path}`;
let open: Record<string, unknown> = {};
let join: Record<string, unknown> = {};
mock.module(site("features/pot-open/use-pot-open.ts"), () => ({ usePotOpen: () => open }));
mock.module(site("features/pot/use-pot-join.ts"), () => ({ usePotJoin: () => join }));
const { PotOpenBox } = await import(site("features/pot-open/pot-open-box.tsx"));
const { PotJoinPanel } = await import(site("features/pot/pot-join-panel.tsx"));
const react = await import(site("node_modules/react/index.js"));
const server = await import(site("node_modules/react-dom/server.node.js"));
const html = (component: unknown, props: Record<string, unknown> = {}) =>
  server.renderToStaticMarkup(react.createElement(component, props)) as string;
const text = (h: string) =>
  h
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ");

const chain = { unixTimestamp: 1_800_000_000n, slot: 1n, epoch: 700n };
const FIRST = {
  shape: "rises",
  tickers: ["Crypto.SOL/USD", "Crypto.ETH/USD", "Crypto.BTC/USD"],
  days: "7",
  bounds: "",
  tier: 1,
};
const boxOf = (offered: string[], step: JoinFlow["step"] | string = "idle", more: Record<string, unknown> = {}) => ({
  open: offered.length > 0,
  plan: { offered, shape: offered[0] ?? null, reading: true, exponent: false, pace: false },
  wallet: "W",
  config: null,
  chain,
  world: null,
  draft: { ...FIRST, shape: offered[0] ?? "rises" },
  setDraft: () => undefined,
  question: { gap: "bounds" },
  flow: { step },
  review: async () => undefined,
  sign: async () => undefined,
  reset: () => undefined,
  ...more,
});

const ready = {
  answer: 0,
  answerName: "BTC",
  summary: { lines: ["Join pot P on answer 0 (counted from 0) with 5 SOL from W"] },
};
const props = (answer: number, name: string) => ({
  pot: "P",
  opening: "100",
  answer,
  name,
  usdc: false,
  weightLines: [],
  quote: () => null,
  reload: () => undefined,
  onClose: () => undefined,
  onBusy: () => undefined,
});
const reviewFlow = (answer: number, wallet: string): JoinFlow =>
  ({ step: "review", answer, wallet, amount: 5n, turbo: false, ready }) as unknown as JoinFlow;

describe("the pot's surfaces, rendered", () => {
  test("the creation box draws nothing while no shape is offered, and only the shapes it offers", () => {
    open = boxOf([]);
    expect(html(PotOpenBox)).toBe("");
    open = boxOf(["rises", "falls"]);
    const f4 = text(html(PotOpenBox));
    expect(f4).toContain("Which rises most");
    expect(f4).toContain("Which falls most");
    expect(f4).toContain("Ask which of three to eight prices rises or falls most. Anyone");
    expect(f4).not.toContain("or where");
    for (const hidden of [
      "Where a price closes",
      "Where the network's pace lands",
      "network's pace",
      "A range includes",
    ])
      expect(f4).not.toContain(hidden);
    open = boxOf(["ranges"], "idle", { draft: { ...FIRST, shape: "ranges" } });
    const f5 = text(html(PotOpenBox));
    expect(f5).toContain("Where a price closes");
    expect(f5).toContain("Ask where a price closes. Anyone");
    expect(f5).not.toContain("Where the network's pace lands");
    expect(f5).not.toContain("Which rises most");
  });

  test("after a refusal or a failure the box can be edited and sent again, with the page's own line", () => {
    for (const [step, line] of [
      ["refused", "Entries are closed."],
      ["failed", "Nothing was signed."],
      ["declined", "Your wallet did not send this."],
      ["unsure", "we could not see it land"],
    ] as const) {
      open = boxOf(["rises", "falls"], step, {
        flow: { step, why: "Entries are closed. This pot no longer takes entries." },
      });
      const out = html(PotOpenBox);
      expect([step, text(out).includes(line)]).toEqual([step, true]);
      expect([step, out.includes("inert")]).toEqual([step, false]);
    }
    open = boxOf(["rises"], "preparing");
    expect(html(PotOpenBox)).toContain("inert");
  });

  test("a review is drawn only for the answer and the wallet it was prepared for, and names the answer by its own text", () => {
    join = {
      flow: reviewFlow(0, "W"),
      wallet: "W",
      review: async () => undefined,
      sign: async () => undefined,
      reset: () => undefined,
    };
    const right = text(html(PotJoinPanel, props(0, "BTC")));
    expect(right).toContain("Answer: BTC");
    expect(right).toContain("Join pot P on answer 0");
    // The same flow state under another answer or another wallet draws no review and no signature button.
    for (const [answer, wallet] of [
      [1, "W"],
      [0, "OTHER"],
    ] as const) {
      join = { ...join, flow: reviewFlow(0, "W"), wallet };
      const out = html(PotJoinPanel, props(answer, "ETH"));
      expect([answer, wallet, out.includes("pot-review"), out.includes("Sign in wallet")]).toEqual([
        answer,
        wallet,
        false,
        false,
      ]);
    }
  });

  test("after a landed join another answer can be joined without a reload", () => {
    join = {
      flow: { step: "landed", signature: "s" },
      wallet: "W",
      review: async () => undefined,
      sign: async () => undefined,
      reset: () => undefined,
    };
    const out = text(html(PotJoinPanel, props(0, "BTC")));
    expect(out).toContain("Joined. Your entry is in.");
    expect(out).toContain("Join another answer");
  });

  test("the panel's key changes with the answer, the wallet and the opening, so no flow survives them", () => {
    const base = { wallet: "W", opening: "100", answer: 0 };
    const keys = [
      base,
      { ...base, answer: 1 },
      { ...base, wallet: "W2" },
      { ...base, wallet: null },
      { ...base, opening: "200" },
    ].map(panelKey);
    expect(new Set(keys).size).toBe(5);
    expect(reviewOf(reviewFlow(0, "W"), base)).not.toBeNull();
    expect([
      reviewOf(reviewFlow(0, "W"), { ...base, answer: 1 }),
      reviewOf(reviewFlow(0, "W"), { ...base, wallet: "W2" }),
    ]).toEqual([null, null]);
  });

  test("the hooks still go through the gate: the box's plan, the lists' filter, the page's reading", () => {
    const src = (file: string) => readFileSync(site(`features/${file}`), "utf8");
    expect(src("pot-open/use-pot-open.ts")).toContain("openPlan(config, wallet, draft.shape, flow.step)");
    expect(src("pot-open/use-pot-open.ts")).toContain("reader.set(reading)");
    expect(src("pot/use-pot-lists.ts")).toContain("listedOf(config, open, null)");
    expect(src("pot/use-pot-lists.ts")).toContain("reader.set(reading)");
    // Sprint 51: the wallet's own rows read nothing while no pot format is on or no wallet is connected, and are filtered the same way.
    expect(src("pot/use-own-pots.ts")).toContain("potReading(config) && wallet !== null");
    expect(src("pot/use-own-pots.ts")).toContain("listedOf(config, got.rows, wallet)");
    expect(src("pot/use-own-pots.ts")).toContain("if (!reading) return;");
    // The closed page reads nothing before the config and is hidden by the page's own gate.
    expect(src("pot/closed-load.ts")).toContain("potItemShown(config, answer.names, wallet)");
    expect(src("pot/use-pot.ts")).toContain("potReading(config)");
    expect(src("pot/use-pot.ts")).toContain("reader.set(reading)");
    expect(src("pot/load.ts")).toContain("potVisible(config, { format: cake.format, sources }, wallet)");
    expect(src("pot/pot-page.tsx")).toContain("key={panelKey(");
  });
});

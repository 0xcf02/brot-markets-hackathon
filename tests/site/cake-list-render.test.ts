/**
 * Purpose: kind 19's answers on the four list surfaces, rendered (Sprint 49's fix round, coordinator M5 and L8): a closed
 *          campaign's list item carries its Cake's names (`cake`), and the components that print them say them: My entries'
 *          row ("Answer: <name>" and the question), My wins' card, the Victory Screen's card and post, and "Answered
 *          recently"; without a `cake` each keeps the neutral pair and "A two-answer question"; a `house_demo` of `null`
 *          hides a win on every opening, a demonstration (true) always, and only `false` shows it. Needs no binary.
 *          Filter: `bun test tests/ -t "kind 19 rendered on the list surfaces"`.
 * Version: 0.1.0
 * Sprint:  49 (lane qw, the fix round)
 */
import { beforeAll, describe, expect, test } from "bun:test";

import { ClosedCampaignSchema, type CakeNames, type ClosedCampaign } from "@brot/sdk/schemas";

import { CAKE_COPY } from "../../app/features/cake/copy";
import { closedCard } from "../../app/features/campaigns/closed";
import { ISLAND_FIRST } from "../../app/features/campaigns/closed-fixtures";
import { closedQuestionOf } from "../../app/features/victory/closed-question";
import { withClosed } from "../../app/features/my-entries/closed-rows";
import type { Row } from "../../app/features/my-entries/model";
import { NOTHING } from "../../app/features/my-entries/received";
import { hiddenDemo, winsOf } from "../../app/features/my-wins/model";
import { postText } from "../../app/features/victory/copy";
import { closedWinCampaignOf, winView } from "../../app/features/victory/present";

const site = (path: string) => `${import.meta.dir}/../../app/${path}`;
let render: (component: unknown, props: Record<string, unknown>) => string;
const C: Record<string, unknown> = {};
const SOL = "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d";
const ETH = "ff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace";
const LAMPORTS = 1_000_000_000n;
const NOW = 1_800_000_000n;
/** SOL against ETH, YES backing group 1 (`order_desc`): YES is ETH, NO is SOL. */
const DUEL: CakeNames = {
  format: "Duel",
  deadline_at: "1764604800",
  subjects: [
    { source: "PythPrice", field: 0, key: SOL, group: 0 },
    { source: "PythPrice", field: 0, key: ETH, group: 1 },
  ],
  order_desc: true,
  line: null,
  epochs: null,
};
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ");
const item = (more: Partial<ClosedCampaign> = {}): ClosedCampaign =>
  ClosedCampaignSchema.parse({
    ...{ ...ISLAND_FIRST, kind: "CakeAnswer", outcome: "Yes", state: "paid", deadline_at: DUEL.deadline_at },
    ...more,
  });
const shell = (): Row =>
  ({
    ...{
      campaign: ISLAND_FIRST.campaign,
      id: "19",
      title: "x",
      sentence: { kind: "CakeAnswer" },
      state: "closedAccount",
    },
    ...{ sides: { yes: LAMPORTS, no: 0n }, payout: { kind: "none" }, opener: null, isCreator: false, pot: null },
    ...{ team: false, opening: null, clock: null, pending: false, at: 1n, opening_: null },
    received: { ...NOTHING, asBaker: 2n * LAMPORTS, entrySettled: true },
  }) as unknown as Row;

beforeAll(async () => {
  const react = await import(site("node_modules/react/index.js"));
  const server = await import(site("node_modules/react-dom/server.node.js"));
  render = (component, props) => server.renderToStaticMarkup(react.createElement(component, props));
  for (const [file, name] of [
    ["my-entries/entry-row.tsx", "EntryRow"],
    ["my-wins/win-card.tsx", "WinCard"],
    ["home/home-side.tsx", "HomeSide"],
  ])
    C[name] = (await import(site(`features/${file}`)))[name];
});

describe("kind 19 rendered on the list surfaces", () => {
  test("My entries' row and My wins' card say the answers' names, and the neutral pair without a `cake`", () => {
    for (const [cake, yes] of [
      [DUEL, "ETH"],
      [null, CAKE_COPY.neutral.yes],
    ] as const) {
      const row = withClosed(shell(), item({ cake, house_demo: false }));
      const entry = text(render(C.EntryRow as never, { row, onChange: () => undefined }));
      expect(entry).toContain(yes);
      expect(entry).toContain(cake ? "Does ETH rise more than SOL" : "A two-answer question");
      const [win] = winsOf([{ ...row, answer: "Yes" } as Row], new Map([[row.campaign, false]]));
      expect(text(render(C.WinCard as never, { win }))).toContain(yes);
    }
  });

  test('the Victory Screen\'s card and post, and "Answered recently"', () => {
    const named = item({ cake: DUEL, house_demo: false });
    const plain = item({ house_demo: false });
    const win = {
      ...{
        put: { yes: LAMPORTS, no: 0n, turbo: 0n, voucher: 0n },
        back: { amount: 3n * LAMPORTS, turbo: 0n },
        settledAt: NOW,
      },
      key: { signature: "5".repeat(88), ix: 0, inner: 1 },
    };
    const view = (i: ClosedCampaign) =>
      winView(closedWinCampaignOf(i), win, closedQuestionOf(i), null, "https://example.invalid", true);
    expect([view(named).outcomeWord, view(plain).outcomeWord]).toEqual(["ETH", CAKE_COPY.neutral.yes]);
    const post = (i: ClosedCampaign) =>
      postText(view(i).card, { question: true, amount: true, usd: false, entry: true }, "https://brot.markets/c/7");
    expect(post(named)).toContain("ETH");
    expect(closedQuestionOf(plain)).toBe("A two-answer question?");
    for (const [i, yes] of [
      [named, "ETH"],
      [plain, CAKE_COPY.neutral.yes],
    ] as const) {
      const at = BigInt(i.closed_at ?? 0) + 3_600n;
      const html = text(
        render(C.HomeSide as never, { cards: [{ ...closedCard(i, at), listed: true }], now: at, loading: false }),
      );
      expect(html).toContain(yes);
    }
  });

  test("a win on a demonstration is hidden: `house_demo` true, null and absent on every opening; only false shows it", () => {
    const demo = (house_demo: boolean | null | undefined, origin = "Wallet") =>
      closedWinCampaignOf({ ...item({ cake: DUEL }), house_demo, origin } as ClosedCampaign).demo;
    expect([demo(true), demo(null), demo(undefined), demo(false)]).toEqual([true, true, true, false]);
    expect([demo(null, "House"), demo(false, "House"), demo(null, "Paid")]).toEqual([true, false, true]);
    // My wins reads the same rule from the row's own flag: only `false` shows a kind 19 row (`hiddenDemo`).
    const row = (houseDemo?: boolean | null) =>
      hiddenDemo({ sentence: { kind: "CakeAnswer" } as Row["sentence"], campaign: "c", houseDemo: houseDemo as never });
    expect([row(false), row(true), row(null), row(undefined)]).toEqual([false, true, true, true]);
  });
});

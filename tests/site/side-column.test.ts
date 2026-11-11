/**
 * Purpose: the campaign page's right column stops being sticky once it is taller than the window under the top bar
 *          (Sprint 36 lane s36f1's fix round): the pre-beta re-runs found "Pay with a voucher" and then the creator's
 *          cancel under a 900 px window's fold of the stuck column. The rule (`tooTall`), and the column as the server
 *          draws it before any measure: sticky (`cp-side`), its blocks inside. Filter: `bun test tests/site -t "side column"`.
 * Version: 0.1.0
 * Sprint:  36 (pre-beta verification), fix lane s36f1
 *
 * The component is imported by a computed path, so the tests' typecheck does not follow it into the site's TSX.
 */
import { describe, expect, test } from "bun:test";

const site = (path: string) => `${import.meta.dir}/../../app/${path}`;

describe("the campaign page's side column", () => {
  test("taller than the window less the top bar's room: plain, so its last blocks scroll into view", async () => {
    const { tooTall, STICKY_ROOM_PX } = await import(site("features/campaign-page/side-column.tsx"));
    expect(STICKY_ROOM_PX).toBe(100);
    expect(tooTall(800, 900)).toBe(false);
    expect(tooTall(801, 900)).toBe(true);
    expect(tooTall(1_400, 2_000)).toBe(false);
  });

  test("the server draws it sticky, with its blocks inside", async () => {
    const react = await import(site("node_modules/react/index.js"));
    const server = await import(site("node_modules/react-dom/server.node.js"));
    const { SideColumn } = await import(site("features/campaign-page/side-column.tsx"));
    const html = server.renderToStaticMarkup(
      react.createElement(SideColumn, null, react.createElement("p", null, "x")),
    );
    expect(html).toBe('<div class="cp-side" data-tall="0"><p>x</p></div>');
  });
});

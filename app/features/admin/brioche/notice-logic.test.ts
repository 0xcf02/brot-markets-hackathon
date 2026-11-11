/**
 * Purpose: the notification center's pure logic without a browser: the inbox's path for each filter and page, the
 *          notices grouped by day (today, yesterday, older dates, each once), where a notice leads, the bell's
 *          number, the pause that never ends, and how a partner follows a card (silence first, then card, list, board).
 * Version: 0.1.0
 * Sprint:  Brioche Q3, 2026-11-02
 */
import { describe, expect, test } from "bun:test";

import { bellCount, byDay, cardFollow, inboxPath, NO_FOLLOW, noticeHref, pausedForGood } from "./notice-logic";
import type { Notice } from "./notice-types";

const CARD = "0f8c2a3e-5b6d-4e7f-8a9b-0c1d2e3f4a5b";
const LIST = "1f8c2a3e-5b6d-4e7f-8a9b-0c1d2e3f4a5b";
const BOARD = "2f8c2a3e-5b6d-4e7f-8a9b-0c1d2e3f4a5b";

const notice = (id: number, at: number): Notice => ({
  ...{ id, kind: "comment", title: `n${id}`, lines: [], cardId: null, boardId: null },
  ...{ actor: null, at, updatedAt: at, readAt: null },
});

describe("the inbox's path", () => {
  test("only what is asked, in a stable order", () => {
    expect(inboxPath({ unread: false, kind: null })).toBe("notices");
    expect(inboxPath({ unread: true, kind: null })).toBe("notices?unread=1");
    expect(inboxPath({ unread: true, kind: "mentioned" }, 120)).toBe("notices?unread=1&kind=mentioned&before=120");
    expect(inboxPath({ unread: false, kind: "due" }, 7)).toBe("notices?kind=due&before=7");
  });
});

describe("notices by day", () => {
  test("today, yesterday and older dates, each day once, in the order met", () => {
    const now = new Date(2026, 10, 2, 15, 0).getTime();
    const days = byDay(
      [
        notice(5, new Date(2026, 10, 2, 14, 0).getTime()),
        notice(4, new Date(2026, 10, 2, 0, 5).getTime()),
        notice(3, new Date(2026, 10, 1, 23, 59).getTime()),
        notice(2, new Date(2026, 9, 28, 9, 0).getTime()),
        notice(1, new Date(2026, 9, 28, 8, 0).getTime()),
      ],
      now,
    );
    expect(days.map((d) => d.label)).toEqual(["today", "yesterday", new Date(2026, 9, 28).getTime()]);
    expect(days.map((d) => d.notices.map((n) => n.id))).toEqual([[5, 4], [3], [2, 1]]);
  });

  test("nothing gives no day", () => {
    expect(byDay([], Date.now())).toEqual([]);
  });
});

describe("where a notice leads", () => {
  test("its card's own link first, then its board, else nowhere", () => {
    expect(noticeHref({ cardId: CARD, boardId: BOARD })).toBe(`/admin/brioche/c/${CARD}`);
    expect(noticeHref({ cardId: null, boardId: BOARD })).toBe(`/admin/brioche/b/${BOARD}`);
    expect(noticeHref({ cardId: null, boardId: null })).toBeNull();
    expect(noticeHref({ cardId: null, boardId: null, link: "https://brot.markets/admin/vitrine" })).toBe(
      "https://brot.markets/admin/vitrine",
    );
    expect(noticeHref({ cardId: null, boardId: null, link: "https://evil.example/brot.markets/" })).toBeNull();
    expect(noticeHref({ cardId: CARD, boardId: null, link: "https://brot.markets/x" })).toBe(`/admin/brioche/c/${CARD}`);
    // A link to the /dev0x panel opens the same page in the panel that shows it (the router adds its base path).
    expect(noticeHref({ cardId: null, boardId: null, link: "https://brot.markets/dev0x/admin/vitrine" })).toBe(
      "/admin/vitrine",
    );
    expect(noticeHref({ cardId: null, boardId: null, link: "https://brot.markets/dev0x/news" })).toBe(
      "https://brot.markets/dev0x/news",
    );
  });
});

describe("the bell and the pause", () => {
  test("the bell stops counting at 99", () => {
    expect([0, 7, 99, 100, 4000].map(bellCount)).toEqual(["0", "7", "99", "99+", "99+"]);
  });

  test("a pause until 2100 is until turned back on", () => {
    expect(pausedForGood(null)).toBe(false);
    expect(pausedForGood(Date.now() + 3_600_000)).toBe(false);
    expect(pausedForGood(Date.UTC(2100, 0, 1))).toBe(true);
  });
});

describe("how a card is followed", () => {
  test("silence wins, then the card itself, its list, its board", () => {
    const all = { board: true, lists: [LIST], cards: [CARD], muted: [] };
    expect(cardFollow(NO_FOLLOW, CARD, LIST)).toBe("none");
    expect(cardFollow({ ...NO_FOLLOW, board: true }, CARD, LIST)).toBe("board");
    expect(cardFollow({ ...NO_FOLLOW, board: true, lists: [LIST] }, CARD, LIST)).toBe("list");
    expect(cardFollow(all, CARD, LIST)).toBe("card");
    expect(cardFollow({ ...all, cards: [], muted: [CARD] }, CARD, LIST)).toBe("muted");
    expect(cardFollow({ ...NO_FOLLOW, lists: [LIST] }, CARD, "other")).toBe("none");
  });
});

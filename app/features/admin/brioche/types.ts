/**
 * Purpose: the board's shapes as brot-brioche answers them (services/brioche/README.md): boards, lists, labels, card
 *          fronts and cards in full, the team's members, a board read whole, a live event, and a refusal. Times are
 *          milliseconds since 1970, null when unset.
 * Version: 0.1.0
 * Sprint:  Brioche Q1 (docs/technical/BRIOCHE.md), 2026-11-01
 */
export type Color = "crust" | "yes" | "no" | "warn" | "price" | "burn" | "lock" | "pool" | "stake" | "curve";

export type Board = {
  id: string;
  title: string;
  description: string;
  color: Color;
  starred: boolean;
  createdBy: string;
  createdAt: number;
  archivedAt: number | null;
  open: number;
  late: number;
};

export type List = { id: string; boardId: string; title: string; position: string; wipLimit: number | null };
export type Label = { id: string; boardId: string; name: string; color: Color };

export type CardFront = {
  id: string;
  shortId: number;
  boardId: string;
  listId: string;
  position: string;
  title: string;
  hasDescription: boolean;
  startAt: number | null;
  dueAt: number | null;
  doneAt: number | null;
  people: string[];
  labels: string[];
  createdBy: string;
  updatedBy: string;
  updatedAt: number;
  version: number;
};
export type Card = CardFront & { description: string; createdAt: number };

export type Member = { wallet: string; role: string };
export type BoardView = { board: Board; lists: List[]; cards: CardFront[]; labels: Label[] };

export type LiveEvent = {
  board: string;
  kind: "board" | "list" | "card" | "label";
  id: string;
  action: string;
  actor: string;
  at: number;
};

export type Refusal = { error: string; message: string; field?: string; current?: Card };

/** What a card's change may carry (the service checks each field again). */
export type CardPatch = Partial<{
  title: string;
  description: string;
  startAt: number | null;
  dueAt: number | null;
  done: boolean;
  people: string[];
  labels: string[];
  archived: boolean;
}>;

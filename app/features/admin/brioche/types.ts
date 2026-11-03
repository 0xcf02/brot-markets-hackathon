/**
 * Purpose: the board's shapes as brot-brioche answers them (services/brioche/README.md): boards, lists, labels, card
 *          fronts and cards in full, the team's members, a board read whole, a live event, and a refusal. Times are
 *          milliseconds since 1970, null when unset. From Q2, a card's parts (checklists, comments, files, links), its
 *          history, a board's templates and its archive. From Q3, what the caller follows on a board read whole.
 *          From Q4, a search's hits and "My cards".
 * Version: 0.4.0
 * Sprint:  Brioche Q1 (docs/technical/BRIOCHE.md), 2026-11-01; Q2, 2026-11-02; Q3 and Q4, 2026-11-02
 */
import type { Following } from "./notice-types";

export type Color ="crust" | "yes" | "no" | "warn" | "price" | "burn" | "lock" | "pool" | "stake" | "curve";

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
  isTemplate: boolean;
  /** The id of the image file shown as the cover. */
  cover: string | null;
  items: number;
  itemsDone: number;
  commentCount: number;
  fileCount: number;
};

export type Item = { id: string; text: string; doneAt: number | null; wallet: string | null; dueAt: number | null };
export type Checklist = { id: string; title: string; items: Item[] };
export type Comment = {
  id: string;
  author: string;
  wallet: string;
  body: string;
  mentions: string[];
  at: number;
  editedAt: number | null;
};
export type FileInfo = { id: string; name: string; mime: string; bytes: number; author: string; at: number; image: boolean };
export type Linked = {
  id: string;
  shortId: number;
  title: string;
  boardId: string;
  boardTitle: string;
  listTitle: string;
  doneAt: number | null;
  archived: boolean;
};
export type Card = CardFront & {
  description: string;
  createdAt: number;
  checklists: Checklist[];
  comments: Comment[];
  files: FileInfo[];
  links: Linked[];
};
export type Activity = { id: number; actor: string; action: string; detail: Record<string, unknown>; at: number };
export type Archived = {
  lists: (List & { archivedAt: number })[];
  cards: (CardFront & { archivedAt: number; listTitle: string; listArchived: boolean })[];
};

export type Member = { wallet: string; role: string };
export type Template = { id: string; title: string };
export type BoardView = {
  board: Board;
  lists: List[];
  cards: CardFront[];
  labels: Label[];
  templates: Template[];
  /** From Q3: what the caller follows and silenced on this board. */
  following?: Following;
};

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

/** Q4: one search hit, with the passage that matched and its highlighted [start, end) places. */
export type Hit = {
  id: string;
  shortId: number;
  boardId: string;
  boardTitle: string;
  listTitle: string;
  title: string;
  dueAt: number | null;
  doneAt: number | null;
  archived: boolean;
  where: "title" | "description" | "comment" | "checklist" | "number";
  snippet: string;
  marks: [number, number][];
};

/** Q4: "My cards", every board's cards and checklist items in the caller's name. */
export type MyCard = CardFront & { boardTitle: string; listTitle: string };
export type MyItem = {
  id: string;
  text: string;
  dueAt: number | null;
  doneAt: number | null;
  cardId: string;
  cardShortId: number;
  cardTitle: string;
  boardId: string;
  boardTitle: string;
};
export type Mine = { cards: MyCard[]; items: MyItem[] };

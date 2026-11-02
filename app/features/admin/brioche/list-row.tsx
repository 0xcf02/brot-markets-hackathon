/**
 * Purpose: one row of the List view (list-view.tsx), edited in place: the number opens the card (and takes the arrow
 *          keys); the title saves on Enter or when the field is left, Escape puts it back; the list moves the card to the
 *          end of the one chosen; the partners are toggles; the due date is the browser's own date and time field; done
 *          is a checkbox. Labels and the last change are shown, not edited here.
 * Version: 0.1.0
 * Sprint:  Brioche Q4, 2026-11-02
 */
"use client";

import { Due, LabelChip, Mark, when } from "./bits";
import { VIEWS_COPY } from "./copy-views";
import { dueState, fromLocalInput, toggled, toLocalInput } from "./logic";
import type { CardFront, CardPatch, Label, List, Member } from "./types";

const L = VIEWS_COPY.list;
type Props = {
  card: CardFront;
  lists: List[];
  labels: ReadonlyMap<string, Label>;
  members: Member[];
  now: number;
  onOpen: (cardId: string) => void;
  onPatch: (patch: CardPatch) => void;
  onMove: (listId: string) => void;
};

const cell = "border-t border-line px-2 py-1.5 align-middle";
const field = "min-h-8 w-full rounded-sm border border-transparent bg-transparent px-1.5 text-sm text-text hover:border-line focus:border-field-line";

export function ListRow({ card, lists, labels, members, now, onOpen, onPatch, onMove }: Props) {
  const due = dueState(card, now);
  return (
    <tr className="hover:bg-row-hover" data-testid="brioche-list-row">
      <td className={cell}>
        <button
          type="button"
          onClick={() => onOpen(card.id)}
          aria-label={L.open(card.shortId)}
          data-card-id={card.id}
          className="min-h-8 rounded-sm px-1.5 font-display font-bold text-dim hover:text-text"
        >
          #{card.shortId}
        </button>
      </td>
      <td className={`${cell} min-w-[220px]`}>
        <input
          key={`${card.id}-${card.version}`}
          defaultValue={card.title}
          maxLength={200}
          aria-label={L.title}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") {
              e.currentTarget.value = card.title;
              e.currentTarget.blur();
            }
          }}
          onBlur={(e) => {
            const t = e.currentTarget.value.trim();
            if (t && t !== card.title) onPatch({ title: t });
            else e.currentTarget.value = card.title;
          }}
          className={`${field} font-medium`}
        />
      </td>
      <td className={cell}>
        <select aria-label={L.list} value={card.listId} onChange={(e) => onMove(e.target.value)} className={field}>
          {lists.map((l) => (
            <option key={l.id} value={l.id}>
              {l.title}
            </option>
          ))}
        </select>
      </td>
      <td className={cell}>
        <span className="flex flex-wrap gap-1">
          {card.labels.flatMap((id) => {
            const l = labels.get(id);
            return l ? [<LabelChip key={id} label={l} className="min-h-5 px-2 text-[11px]" />] : [];
          })}
        </span>
      </td>
      <td className={cell}>
        <span role="group" aria-label={L.pickPeople} className="flex gap-1">
          {members.map((m) => (
            <button
              key={m.wallet}
              type="button"
              aria-pressed={card.people.includes(m.wallet)}
              onClick={() => onPatch({ people: toggled(card.people, m.wallet) })}
              className={card.people.includes(m.wallet) ? "rounded-full" : "rounded-full opacity-35 hover:opacity-100"}
            >
              <Mark label={m.role} />
            </button>
          ))}
        </span>
      </td>
      <td className={`${cell} min-w-[200px]`}>
        <span className="flex items-center gap-1.5">
          {due && card.dueAt !== null ? <Due dueAt={card.dueAt} state={due} /> : null}
          <input
            type="datetime-local"
            key={`${card.id}-${card.dueAt}`}
            defaultValue={toLocalInput(card.dueAt)}
            aria-label={L.due}
            onBlur={(e) => {
              const v = fromLocalInput(e.currentTarget.value);
              if (v !== card.dueAt) onPatch({ dueAt: v });
            }}
            className={`${field} w-auto`}
            suppressHydrationWarning
          />
        </span>
      </td>
      <td className={`${cell} text-center`}>
        <input
          type="checkbox"
          checked={card.doneAt !== null}
          aria-label={L.done}
          onChange={(e) => onPatch({ done: e.target.checked })}
          className="size-4 accent-[var(--accent)]"
        />
      </td>
      <td className={`${cell} whitespace-nowrap text-xs text-dim`} suppressHydrationWarning>
        {when(card.updatedAt)}
      </td>
    </tr>
  );
}

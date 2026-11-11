// Purpose: which outfit Baked wears, for the page on screen: null is his own poses (public/mascot/), a name is the
// folder of the same eight poses dressed for an event (public/mascot/<name>/). A page sets it while mounted and clears it
// on leaving (features/campaign-page/event-island.tsx); the mascot (components/mascot.tsx) follows it.
// Version: 0.1.0 · 2026-11-10 (IslandDAO V5's final day: the beach outfit)

type Listener = (outfit: string | null) => void;

let current: string | null = null;
const listeners = new Set<Listener>();

/** The outfit now, for a mascot that starts after a page set it. */
export const mascotOutfit = (): string | null => current;

export function setMascotOutfit(outfit: string | null): void {
  if (outfit === current) return;
  current = outfit;
  for (const listener of listeners) listener(outfit);
}

/** Calls `listener` on each change; returns the way to stop. */
export function onMascotOutfit(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

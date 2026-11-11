"use client";

// Mounts the mascot once for the whole app. Each page decides where it may stand with
// data-perch attributes; see lib/mascot/perches.ts. A page may dress him for an event while it is
// on screen (lib/mascot/outfit.ts): the same eight poses from public/mascot/<outfit>/.

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

import { BRAND } from "@/lib/brand";
import { asset } from "@/lib/base-path";
import { startMascot, type MascotHandle } from "@/lib/mascot/engine";
import { mascotOutfit, onMascotOutfit } from "@/lib/mascot/outfit";

const folderOf = (outfit: string | null): string => (outfit ? asset(`/mascot/${outfit}/`) : asset("/mascot/"));

export function Mascot() {
  const pathname = usePathname();
  const handle = useRef<MascotHandle | null>(null);

  useEffect(() => {
    handle.current = startMascot({ base: folderOf(mascotOutfit()), size: 80, stepped: true, quips: BRAND.quips });
    const off = onMascotOutfit((outfit) => handle.current?.dress(folderOf(outfit)));
    return () => {
      off();
      handle.current?.stop();
      handle.current = null;
    };
  }, []);

  // A route change swaps the perches under it; let it look around again.
  useEffect(() => {
    handle.current?.refresh();
  }, [pathname]);

  return null;
}

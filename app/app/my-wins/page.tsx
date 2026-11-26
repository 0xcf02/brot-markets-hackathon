/**
 * Purpose: the wallet's wins at /my-wins (2026-11-14), each opening its Victory Screen. The page reads the chain in the
 *          browser for the connected wallet (features/my-wins).
 * Version: 0.1.0
 * Sprint:  12 (site: my entries and campaign states), outside the roadmap, 2026-11-14
 */
import { MyWins } from "@/features/my-wins/my-wins";
import { PotsWins } from "@/features/pot/pot-lists";

export default function Page() {
  return (
    <section className="py-2">
      <MyWins />
      <PotsWins />
    </section>
  );
}

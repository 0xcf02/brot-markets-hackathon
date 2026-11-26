/**
 * Purpose: the seeded generator of the pot walks (QUESTION-FORMATS-SPEC 1.0.5 section 15): mulberry32, so a failing seed
 *          replays. Split out of ./questions-pot-walk.test.ts.
 * Version: 0.1.0
 * Sprint:  50 (the fix round, item 8)
 */
export function stream(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  const pick = (n: number) => Math.floor(next() * n);
  const shuffle = <T>(items: T[]) => {
    const out = [...items];
    for (let i = out.length - 1; i > 0; i--) {
      const j = pick(i + 1);
      [out[i], out[j]] = [out[j]!, out[i]!];
    }
    return out;
  };
  return { next, pick, shuffle };
}

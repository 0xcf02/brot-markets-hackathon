/**
 * Purpose: the token beside its ticker on the site (Sprint 43 §7.1), pure: a curve's name ends with its mint's last
 *          four characters once the mint is read and with the pool's before; the token a label shows, only once its
 *          mint is known, with the printable ticker (the SDK's `tickerOf`: a reserved or non-ASCII one is none) and a
 *          reviewed name that wins; what the label calls it; and where the picture is asked for: the read API's
 *          `/api/v1/icons/<mint>`, never anything a creator wrote, and nothing for what is not an address.
 *          Filter: `bun test tests/ -t "a token's label"`.
 * Version: 0.1.0
 * Sprint:  43 (the token beside its ticker)
 */
import { describe, expect, test } from "bun:test";

import { curveName, curveToken } from "../../app/features/campaigns/curve-name";
import { tokenIconUrl } from "../../app/features/tokens/icon-url";
import { tokenTitle } from "../../app/features/tokens/token-ref";

const POOL = "12uLN2texEDbadM4WzJm6Dry8Quc8qFpDQEwhSdi7Dny";
const MINT = "6PW26Tqsuc6qeNK6Cp7mWj1KuM1X7NUCG97x6MJHBAGS";
const ascii = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));

describe("a token's label", () => {
  test("the curve's name ends with the mint once read, the pool's before; a reviewed name as written", () => {
    expect(curveName(POOL, { symbol: ascii("TEST") })).toBe("$TEST (…7Dny)");
    expect(curveName(POOL, { symbol: ascii("TEST"), mint: MINT })).toBe("$TEST (…BAGS)");
    expect(curveName(POOL, { mint: MINT })).toBe("Token (…BAGS)");
    expect(curveName(POOL, { reviewed: "$BROT", mint: MINT })).toBe("$BROT");
  });

  test("the token exists only with its mint; the ticker is the printable one; a reviewed name is kept", () => {
    expect(curveToken({ symbol: ascii("TEST") })).toBeNull();
    expect(curveToken({ symbol: ascii("TEST"), mint: MINT })).toEqual({ mint: MINT, ticker: "TEST", reviewed: null });
    expect(curveToken({ symbol: ascii("USDC"), mint: MINT })?.ticker).toBeNull();
    expect(curveToken({ symbol: new TextEncoder().encode("PEPE🐸"), mint: MINT })?.ticker).toBeNull();
    expect(curveToken({ reviewed: "$BROT", symbol: ascii("X"), mint: MINT })?.reviewed).toBe("$BROT");
  });

  test("what the label calls it: the reviewed name, else $TICKER, else Token", () => {
    expect(tokenTitle({ mint: MINT, ticker: "TEST", reviewed: "$BROT" })).toBe("$BROT");
    expect(tokenTitle({ mint: MINT, ticker: "TEST", reviewed: null })).toBe("$TEST");
    expect(tokenTitle({ mint: MINT, ticker: null, reviewed: null })).toBe("Token");
  });

  test("the picture comes from the read API's icons route, for an address only", () => {
    expect(tokenIconUrl(MINT, "https://v5.brot.markets")).toBe(`https://v5.brot.markets/api/v1/icons/${MINT}`);
    expect(tokenIconUrl(MINT, "http://127.0.0.1:4220/")).toBe(`http://127.0.0.1:4220/api/v1/icons/${MINT}`);
    for (const bad of ["", "https://evil.example/x.png", "../../etc", `${MINT}?u=1`, "0OIl".repeat(10)])
      expect(tokenIconUrl(bad, "https://v5.brot.markets")).toBeNull();
  });
});

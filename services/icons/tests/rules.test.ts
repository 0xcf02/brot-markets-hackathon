/**
 * Purpose: the icon service's pure rules: the URL a creator's text may become (src/url.ts: https on 443 only, no
 *          credentials, the length cap, the IPFS and Arweave rewrites, the gateway settings) and what an image is
 *          (src/image.ts: PNG, JPEG, GIF and WebP from a real encoder's bytes, sizes from their headers, SVG, HTML,
 *          a cut header and a too-large side refused). Filter: `bun test services/icons -t "icon rules"`.
 * Version: 0.1.0
 * Sprint:  43 (the token beside its ticker)
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { gatewayOf, iconUrl, MAX_URL, type Gateways } from "../src/url";
import { frameCount } from "../src/frames";
import { sniffImage, type ImageType } from "../src/image";

const GW = { ipfs: "https://ipfs.example.org", arweave: "https://ar.example.org" };
const NONE: Gateways = { ipfs: null, arweave: null };
const at = (raw: string, gw: Gateways = GW) => iconUrl(raw, gw)?.toString() ?? null;
const image = (name: string) => new Uint8Array(readFileSync(new URL(`./images/${name}`, import.meta.url)));
const CID0 = "QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG";
const CID1 = "bafkreihwqhounu3cdwgvk2gc2dqcinpntlccbo3xcy4xuerd24yndldl5q";

describe("icon rules", () => {
  test("only https on port 443, with no credentials; the fragment dropped", () => {
    expect(at("https://cdn.example.com/a.json#x")).toBe("https://cdn.example.com/a.json");
    expect(at("https://cdn.example.com:443/a.json")).toBe("https://cdn.example.com/a.json");
    for (const raw of [
      "http://cdn.example.com/a.json",
      "https://cdn.example.com:8443/a.json",
      "https://u:p@cdn.example.com/a.json",
      "ftp://x/a",
      "file:///etc/passwd",
      "data:image/png;base64,AAAA",
      "javascript:alert(1)",
      "",
      "   ",
      "not a url",
    ])
      expect([raw, at(raw)]).toEqual([raw, null]);
  });

  test("at most 2,048 characters, before and after a rewrite", () => {
    const long = `https://cdn.example.com/${"a".repeat(MAX_URL)}`;
    expect(at(long)).toBeNull();
    expect(at(`https://cdn.example.com/${"a".repeat(MAX_URL - 30)}`)).not.toBeNull();
  });

  test("ipfs:// and ar:// go to their gateway, or nowhere without one", () => {
    expect(at(`ipfs://${CID0}/meta.json`)).toBe(`https://ipfs.example.org/ipfs/${CID0}/meta.json`);
    expect(at(`ipfs://ipfs/${CID0}`)).toBe(`https://ipfs.example.org/ipfs/${CID0}`);
    expect(at("ar://abcDEF_123")).toBe("https://ar.example.org/abcDEF_123");
    expect(at(`ipfs://${CID0}`, NONE)).toBeNull();
    expect(at("ar://abc", NONE)).toBeNull();
  });

  test("a path or subdomain IPFS link on any host goes to the configured gateway", () => {
    expect(at(`https://ipfs.io/ipfs/${CID0}?x=1`)).toBe(`https://ipfs.example.org/ipfs/${CID0}?x=1`);
    expect(at(`https://${CID1}.ipfs.nftstorage.link`)).toBe(`https://ipfs.example.org/ipfs/${CID1}/`);
    expect(at(`https://ipfs.io/ipfs/not-a-cid`)).toBe("https://ipfs.io/ipfs/not-a-cid");
    expect(at(`https://ipfs.io/ipfs/${CID0}`, NONE)).toBe(`https://ipfs.io/ipfs/${CID0}`);
    expect(at(`https://ipfs.example.org/ipfs/${CID0}`)).toBe(`https://ipfs.example.org/ipfs/${CID0}`);
    // the gateway's own subdomain form (where it redirects to) is kept, so the two never send each other back
    expect(at(`https://${CID1}.ipfs.ipfs.example.org/`)).toBe(`https://${CID1}.ipfs.ipfs.example.org/`);
    // a redirect's target is taken as the gateway sends it; ipfs:// still needs the gateway
    expect(iconUrl(`https://dweb.link/ipfs/${CID0}`, GW, false)?.toString()).toBe(`https://dweb.link/ipfs/${CID0}`);
    expect(iconUrl(`ipfs://${CID0}`, GW, false)?.toString()).toBe(`https://ipfs.example.org/ipfs/${CID0}`);
  });

  test("a gateway setting is an https URL without credentials, query or fragment", () => {
    expect(gatewayOf(undefined, "G")).toBeNull();
    expect(gatewayOf("https://gw.example.org/", "G")).toBe("https://gw.example.org");
    for (const bad of ["http://gw.example.org", "https://u:p@gw.example.org", "https://gw.example.org/?a=1", "nope"])
      expect(() => gatewayOf(bad, "G")).toThrow();
  });

  test("real PNG, JPEG, GIF and WebP (lossy and lossless) sniff with their sizes", () => {
    const want = (type: ImageType) => ({ type, width: 37, height: 21 });
    expect(sniffImage(image("orange.png"))).toEqual(want("image/png"));
    expect(sniffImage(image("orange.jpg"))).toEqual(want("image/jpeg"));
    expect(sniffImage(image("orange.gif"))).toEqual(want("image/gif"));
    expect(sniffImage(image("orange-lossy.webp"))).toEqual(want("image/webp"));
    expect(sniffImage(image("orange-lossless.webp"))).toEqual(want("image/webp"));
  });

  test("a WebP with an extended header reads its canvas", () => {
    const vp8x = new Uint8Array(30);
    vp8x.set(
      [..."RIFF"].map((c) => c.charCodeAt(0)),
      0,
    );
    vp8x.set(
      [..."WEBPVP8X"].map((c) => c.charCodeAt(0)),
      8,
    );
    vp8x.set([99, 0, 0, 49, 0, 0], 24); // 100 by 50
    expect(sniffImage(vp8x)).toEqual({ type: "image/webp", width: 100, height: 50 });
    vp8x.set([0, 8, 0], 24); // 2,049 wide
    expect(sniffImage(vp8x)).toBeNull();
  });

  test("SVG, HTML, a cut header, a zero or too-large side: no icon", () => {
    const text = (s: string) => new TextEncoder().encode(s);
    expect(sniffImage(text('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
    expect(sniffImage(text("<!doctype html><img src=x>"))).toBeNull();
    expect(sniffImage(image("too-wide.png"))).toBeNull();
    expect(sniffImage(image("orange.png").slice(0, 20))).toBeNull();
    expect(sniffImage(image("orange.jpg").slice(0, 40))).toBeNull();
    const zero = image("orange.png");
    zero.set([0, 0, 0, 0], 16);
    expect(sniffImage(zero)).toBeNull();
  });

  test("animated pictures: frames counted in GIF, APNG and WebP; all frames together within one 2,048 square", () => {
    const anim: [string, ImageType][] = [
      ["anim-12.gif", "image/gif"],
      ["anim-12.png", "image/png"],
      ["anim-12.webp", "image/webp"],
    ];
    for (const [name, type] of anim) {
      expect([name, frameCount(image(name), type)]).toEqual([name, 12]);
      expect(sniffImage(image(name))).toEqual({ type, width: 64, height: 64 });
    }
    for (const [name, type] of [
      ["orange.gif", "image/gif"],
      ["orange.png", "image/png"],
      ["orange-lossy.webp", "image/webp"],
    ])
      expect([name, frameCount(image(name), type)]).toEqual([name, 1]);
    expect(frameCount(image("heavy-5x1024.gif"), "image/gif")).toBe(5);
    expect(sniffImage(image("heavy-5x1024.gif"))).toBeNull();
    expect(frameCount(image("anim-12.gif").slice(0, 400), "image/gif")).toBeGreaterThanOrEqual(1); // cut short
  });
});

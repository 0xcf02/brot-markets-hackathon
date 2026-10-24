/**
 * Purpose: the site's Proxy (Next 16's name for middleware): an optimistic gate in front of /admin. A request for any
 *          panel page without a current session cookie sealed by this server, for a wallet on the team's list, is sent
 *          to /admin/sign-in with the page it asked for; the sign-in page and its two routes (/admin/auth/) pass. It
 *          reads the cookie only, never the indexer. The check that counts runs again in every page and loader
 *          (features/admin/access/guard.ts), as Next's guide asks: a Proxy is not an authorization layer by itself.
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
import { NextResponse, type NextRequest } from "next/server";

import { cookieNames, readSession } from "@/features/admin/access/session";
import { adminSettings, nowSeconds } from "@/features/admin/access/settings";

const OPEN = ["/admin/sign-in", "/admin/auth/"];

export function proxy(request: NextRequest) {
  // nextUrl.pathname leaves out the base path (/dev0x); a clone keeps it when it is written back.
  const path = request.nextUrl.pathname;
  if (OPEN.some((p) => path === p || path.startsWith(p))) return NextResponse.next();
  const settings = adminSettings();
  const value = settings ? request.cookies.get(cookieNames(settings).session)?.value : undefined;
  if (settings && readSession(value, settings, nowSeconds())) return NextResponse.next();
  const to = request.nextUrl.clone();
  to.pathname = "/admin/sign-in";
  to.search = "";
  to.searchParams.set("next", path);
  return NextResponse.redirect(to);
}

export const config = { matcher: ["/admin/:path*"] };

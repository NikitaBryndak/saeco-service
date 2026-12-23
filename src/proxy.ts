import { NextResponse, type NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import { PAGE_GROUP_OF, findPageForPath, homePathFor } from "@/config/access";

/**
 * Gate for the logged-in area (Next 16 "proxy", formerly middleware). It reads only the signed session token — no DB hit.
 * - No session, or a deactivated account → /login with a callback.
 * - A catalog page the role does not grant → the user's own home page (or "/").
 * Paths outside the catalog (/dashboard root, job detail pages) are open to any authenticated user; ownership and
 * scopes are enforced again by the API guards, so this is a convenience layer, never the only check.
 */
export async function proxy(req: NextRequest) {
    const { pathname, search } = req.nextUrl;
    const token = await getToken({ req, secret: process.env.NEXTAUTH_SECRET });

    if (!token || token.disabled) {
        const callback = encodeURIComponent(pathname + search);
        return NextResponse.redirect(new URL(`/login?callbackUrl=${callback}`, req.url));
    }

    const allowedPages = (token.allowedPages as string[] | undefined) ?? [];
    const page = findPageForPath(pathname);
    // Existing admin tokens may predate this route; the page rechecks the live session.
    const adminFinance = token.role === "admin" && (page?.slug === "bank-transfers" || page?.slug === "account-ledger");
    // Tokens issued before a finance page existed still carry "books"; the page and its API recheck the live role.
    const existingFinance = !!page && PAGE_GROUP_OF[page.slug] === "finance" && allowedPages.includes("books");
    const existingDirector = page?.slug === "finance-analytics" && (token.role === "admin" || token.role === "director");
    const existingFront = (page?.slug === "clients" || page?.slug === "front-products") && allowedPages.includes("front-jobs");
    const existingParts = page?.slug === "recommended-orders" && allowedPages.includes("resources");
    if (page && !adminFinance && !existingFinance && !existingDirector && !existingFront && !existingParts && !allowedPages.includes(page.slug)) {
        const home = homePathFor(allowedPages);
        const target = home === pathname || home === "/" ? "/" : home;
        return NextResponse.redirect(new URL(target, req.url));
    }
    return NextResponse.next();
}

export const config = { matcher: ["/dashboard", "/dashboard/:path*"] };

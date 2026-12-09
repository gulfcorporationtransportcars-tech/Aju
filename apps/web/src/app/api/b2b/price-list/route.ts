import { NextResponse, type NextRequest } from "next/server";
import { API_URL } from "@/lib/api";
import { ACCESS_COOKIE } from "@/lib/session";

/** The trade customer's price list (CSV), fetched with their own sign-in; the token never reaches the browser. */
export async function GET(req: NextRequest) {
  const token = req.cookies.get(ACCESS_COOKIE)?.value;
  if (!token) return NextResponse.redirect(new URL("/en/login?next=%2Fen%2Fb2b", req.url));
  const fwd = req.headers.get("x-forwarded-for");
  const res = await fetch(`${API_URL}/api/v1/portal/b2b/price-list.csv`, {
    headers: { Authorization: `Bearer ${token}`, ...(fwd ? { "X-Forwarded-For": fwd.split(",").pop()!.trim() } : {}) },
    cache: "no-store",
  });
  if (res.status === 401) return NextResponse.redirect(new URL("/en/login?expired=1&next=%2Fen%2Fb2b", req.url));
  if (!res.ok) return new NextResponse("Not available", { status: res.status === 403 ? 404 : res.status });
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dubai" }).format(new Date());
  return new NextResponse(await res.arrayBuffer(), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="luxora-price-list-${day}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}

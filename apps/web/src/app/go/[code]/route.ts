import { NextResponse, type NextRequest } from "next/server";
import { API_URL } from "@/lib/api";

/**
 * Short tracking links (luxora.ae/go/abc123): the API counts the click and answers with a
 * redirect to the campaign's address with its UTM tags; this passes the visitor on.
 * Only http(s) destinations are followed; an unknown code goes to the home page.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const home = new URL("/en", req.url);
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(code)) return NextResponse.redirect(home, 302);
  const fwd = req.headers.get("x-forwarded-for");
  const res = await fetch(`${API_URL}/api/v1/public/go/${code}`, {
    redirect: "manual",
    cache: "no-store",
    headers: fwd ? { "X-Forwarded-For": fwd.split(",").pop()!.trim() } : {},
  }).catch(() => null);
  const location = res && res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
  if (!location) return NextResponse.redirect(home, 302);
  let target: URL;
  try {
    target = new URL(location);
  } catch {
    return NextResponse.redirect(home, 302);
  }
  if (target.protocol !== "https:" && target.protocol !== "http:") return NextResponse.redirect(home, 302);
  const out = NextResponse.redirect(target, 302);
  out.headers.set("Cache-Control", "no-store");
  out.headers.set("X-Robots-Tag", "noindex");
  return out;
}

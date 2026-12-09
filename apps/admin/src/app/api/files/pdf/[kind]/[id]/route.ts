import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { chromium } from "playwright-core";
import { safeId } from "@/lib/forms/body";
import { ACCESS_COOKIE } from "@/lib/session";

const KINDS = new Set(["invoice", "quotation", "contract", "report"]);
/** Where the headless browser reaches this admin server (inside the server or container). */
const INTERNAL = process.env.ADMIN_INTERNAL_URL ?? `http://127.0.0.1:${process.env.PORT ?? "3001"}`;

/**
 * Turns a printable page into a PDF: a headless Chromium opens /print/<kind>/<id> with the
 * signed-in user's own session (so it sees exactly what they may see) and prints it to A4.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ kind: string; id: string }> }) {
  const { kind, id } = await params;
  const safe = safeId(id);
  if (!KINDS.has(kind) || !safe) return new NextResponse("Not found", { status: 404 });
  const token = (await cookies()).get(ACCESS_COOKIE)?.value;
  if (!token) return new NextResponse("Sign in first", { status: 401 });
  const locale = req.nextUrl.searchParams.get("lang") === "ar" ? "ar" : "en";
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox"] });
  try {
    const context = await browser.newContext();
    await context.addCookies([{ name: ACCESS_COOKIE, value: token, url: INTERNAL, httpOnly: true }]);
    const page = await context.newPage();
    const res = await page.goto(`${INTERNAL}/${locale}/print/${kind}/${safe}`, { waitUntil: "networkidle" });
    if (!res || !res.ok()) return new NextResponse("Not found", { status: res?.status() === 404 ? 404 : 502 });
    await page.emulateMedia({ media: "print" });
    const pdf = await page.pdf({ format: "A4", printBackground: true, margin: { top: "12mm", bottom: "12mm", left: "10mm", right: "10mm" } });
    return new NextResponse(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="luxora-${kind}-${safe}.pdf"`, "Cache-Control": "no-store" } });
  } finally {
    await browser.close();
  }
}

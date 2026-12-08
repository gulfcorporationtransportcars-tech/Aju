import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { API_URL } from "@/lib/api";
import { ACCESS_COOKIE } from "@/lib/session";

/** The WPS salary file, fetched with the signed-in user's token and passed straight to the browser. */
export async function GET(_: Request, { params }: { params: Promise<{ period: string }> }) {
  const { period } = await params;
  if (!/^\d{4}-\d{2}$/.test(period)) return new NextResponse("Bad period", { status: 400 });
  const token = (await cookies()).get(ACCESS_COOKIE)?.value;
  if (!token) return new NextResponse("Sign in first", { status: 401 });
  const res = await fetch(`${API_URL}/api/v1/hr/payroll/${period}/wps`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { message?: string; problems?: string[] } | null;
    const text = [body?.message ?? `Error ${res.status}`, ...(body?.problems ?? [])].join("\n");
    return new NextResponse(text, { status: res.status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
  return new NextResponse(await res.arrayBuffer(), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": res.headers.get("content-disposition") ?? `attachment; filename="wps-${period}.SIF"`, "Cache-Control": "no-store" },
  });
}

import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSameOrigin } from "@/lib/admin-auth";
import { rateLimit } from "@/lib/client-auth";
import { createGuestProof, guestCookieName, guestCookieSeconds, readGuestProof } from "@/lib/guest-declaration-token";
import { apiError, readJson } from "@/lib/http";
import { getSupabaseAdmin } from "@/lib/supabase";

export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const { id } = z.object({ id: z.string().uuid() }).parse(await readJson(request, 200));
    const existing = readGuestProof(request.headers);
    if (existing?.id === id) return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
    const supabase = getSupabaseAdmin();
    const ip = (request.headers.get("x-vercel-forwarded-for") || request.headers.get("x-forwarded-for") || "unknown").split(",")[0].trim().slice(0,120);
    await rateLimit(supabase, `guest:start:${createHash("sha256").update(ip).digest("hex")}`, 20, 3600);
    const { cookie } = createGuestProof(id);
    const response = NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
    response.cookies.set(guestCookieName, cookie, { httpOnly: true, secure: new URL(request.url).protocol === "https:", sameSite: "lax", path: "/", maxAge: guestCookieSeconds });
    return response;
  } catch (error) { return apiError(error); }
}

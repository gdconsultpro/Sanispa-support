import { NextResponse } from "next/server";
import { z } from "zod";
import { administrator, requireSameOrigin } from "@/lib/admin-auth";
import { apiError, readJson } from "@/lib/http";
import { manageCustomerAccount } from "@/lib/admin-customer-removal";
const input = z.object({ ids: z.array(z.string().uuid()).min(1).max(25), action: z.literal("delete") }).strict();
export async function POST(request: Request) {
  try {
    const { supabase, user } = await administrator(request.headers);
    requireSameOrigin(request);
    const { ids } = input.parse(await readJson(request, 3000));
    const deleted: string[] = [], failed: Array<{id:string;error:string}> = [];
    for (const id of new Set(ids)) {
      try { await manageCustomerAccount(supabase,user.id,id,"delete"); deleted.push(id); }
      catch (error) { failed.push({ id, error: error instanceof Error ? error.message : "Suppression impossible." }); }
    }
    return NextResponse.json({ deleted, failed }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return apiError(error); }
}

import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/http";
import { requirePartnerPlanningOwner } from "@/lib/partner-auth";
import { followupFilters } from "@/lib/partner-followup";
import { followupError } from "@/lib/partner-followup-server";
export async function GET(request: Request) {
  try {
    const { partner, user, supabase } = await requirePartnerPlanningOwner(request);
    const query = new URL(request.url).searchParams;
    const status = z.string().refine(value => Object.hasOwn(followupFilters, value)).parse(query.get("status") ?? "all");
    const search = z.string().trim().max(140).parse(query.get("search") ?? "");
    const category = z.enum(["sav", "installation"]).parse(query.get("category") ?? "sav");
    const offset = z.coerce.number().int().min(0).max(100000).parse(query.get("offset") ?? 0);
    const [result, team] = await Promise.all([
      supabase.rpc("list_partner_case_followups", { p_partner: partner.id, p_actor: user.id, p_status: status, p_search: search, p_category: category, p_offset: offset }),
      supabase.from("partner_planning_technicians").select("id,name,active").eq("partner_id", partner.id).order("name"),
    ]);
    if (result.error) throw followupError(result.error);
    if (team.error) throw team.error;
    return NextResponse.json({ ...result.data, technicians: team.data }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return apiError(error); }
}

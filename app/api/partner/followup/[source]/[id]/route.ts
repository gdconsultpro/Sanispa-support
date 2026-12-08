import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSameOrigin } from "@/lib/admin-auth";
import { rateLimit } from "@/lib/client-auth";
import { apiError, readJson } from "@/lib/http";
import { requirePartnerPlanner } from "@/lib/partner-auth";
import { followupSchema } from "@/lib/partner-followup";
import { followupError } from "@/lib/partner-followup-server";
const headers = { "Cache-Control": "private, no-store" };
type Context = { params: Promise<{ source: string; id: string }> };
const paramsSchema = z.object({ source: z.enum(["private", "sanispa"]), id: z.string().uuid() });
const command = z.object({ expected: z.number().int().min(0), value: followupSchema }).strict();
async function contextFor(request: Request, context: Context) {
  const { partner, user, supabase } = await requirePartnerPlanner(request);
  const { source, id } = paramsSchema.parse(await context.params);
  return { supabase, args: { p_partner: partner.id, p_actor: user.id, p_source: source, p_id: id } };
}
export async function GET(request: Request, context: Context) {
  try {
    const { supabase, args } = await contextFor(request, context);
    const result = await supabase.rpc("get_partner_case_followup", args);
    if (result.error) throw followupError(result.error);
    return NextResponse.json(result.data, { headers });
  } catch (error) { return apiError(error); }
}
export async function POST(request: Request, context: Context) {
  try {
    const { supabase, args } = await contextFor(request, context);
    requireSameOrigin(request);
    const fields = command.parse(await readJson(request, 65536));
    await rateLimit(supabase, `partner-followup:${args.p_partner}:${args.p_actor}`, 40);
    const saved = await supabase.rpc("save_partner_case_followup", { ...args, p_expected: fields.expected, p_value: fields.value });
    if (saved.error) throw followupError(saved.error);
    const result = await supabase.rpc("get_partner_case_followup", args);
    if (result.error) throw followupError(result.error);
    return NextResponse.json(result.data, { headers });
  } catch (error) { return apiError(error); }
}

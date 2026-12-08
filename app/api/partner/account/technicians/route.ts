import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSameOrigin } from "@/lib/admin-auth";
import { rateLimit } from "@/lib/client-auth";
import { apiError, HttpError, readJson } from "@/lib/http";
import { requirePartnerPlanningOwner } from "@/lib/partner-auth";
const input=z.discriminatedUnion("action",[
 z.object({action:z.literal("save"),id:z.string().uuid(),name:z.string().trim().min(1).max(100)}).strict(),
 z.object({action:z.literal("remove"),id:z.string().uuid()}).strict(),
]);
export async function POST(request:Request){
 try{
  const {partner,user,supabase}=await requirePartnerPlanningOwner(request);requireSameOrigin(request);
  const command=input.parse(await readJson(request,1000));await rateLimit(supabase,`partner-team-manage:${partner.id}`,40);
  const result=await supabase.rpc("manage_partner_technician",{p_partner:partner.id,p_actor:user.id,p_id:command.id,p_name:command.action==="save"?command.name:null,p_remove:command.action==="remove"});
  if(result.error?.message.includes("TEAM_LIMIT_REACHED"))throw new HttpError(409,"L’entreprise dispose déjà de 50 intervenants actifs.");
  if(result.error?.message.includes("TECHNICIAN_RETIRED"))throw new HttpError(409,"Cet intervenant a déjà été retiré. Actualisez votre compte.");
  if(result.error?.message.includes("TECHNICIAN_NOT_FOUND"))throw new HttpError(404,"Cet intervenant est introuvable dans votre entreprise.");
  if(result.error?.code==="40P01"||result.error?.code==="40001")throw new HttpError(409,"Le planning a changé. Réessayez le retrait.");
  if(result.error)throw result.error;
  return NextResponse.json(result.data,{headers:{"Cache-Control":"private, no-store"}});
 }catch(error){return apiError(error);}
}

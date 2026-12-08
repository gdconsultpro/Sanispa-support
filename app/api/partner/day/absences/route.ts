import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSameOrigin } from "@/lib/admin-auth";
import { rateLimit } from "@/lib/client-auth";
import { apiError, HttpError, readJson } from "@/lib/http";
import { requirePartnerPlanner } from "@/lib/partner-auth";
const input=z.discriminatedUnion("action",[
  z.object({action:z.literal("save"),id:z.string().uuid(),starts_at:z.string().datetime({offset:true}),ends_at:z.string().datetime({offset:true}),label:z.string().trim().max(100)}).strict(),
  z.object({action:z.literal("remove"),id:z.string().uuid()}).strict(),
]);
export async function POST(request:Request){
  try{
    const {partner,user,technicianId,supabase}=await requirePartnerPlanner(request);requireSameOrigin(request);
    if(partner.role!=="technician" || !technicianId)throw new HttpError(403,"Votre compte doit être rattaché à votre ligne de technicien.");
    const command=input.parse(await readJson(request,1000));
    if(command.action==="save" && Date.parse(command.starts_at)>=Date.parse(command.ends_at))throw new HttpError(400,"La fin doit être après le début de l’indisponibilité.");
    await rateLimit(supabase,`personal-absence:${partner.id}:${user.id}`,40);
    const result=await supabase.rpc("set_partner_personal_absence",{p_partner:partner.id,p_actor:user.id,p_id:command.id,
      p_start:command.action==="save"?command.starts_at:null,p_end:command.action==="save"?command.ends_at:null,
      p_label:command.action==="save"?command.label:null,p_remove:command.action==="remove"});
    if(result.error?.message.includes("ABSENCE_OVERLAPS_APPOINTMENT"))throw new HttpError(409,"Une intervention est déjà prévue sur cette période. Contactez le responsable pour la déplacer ou déclinez-la avant de bloquer ce créneau.");
    if(result.error?.message.includes("TECHNICIAN_ACCOUNT_REQUIRED"))throw new HttpError(403,"Votre rattachement au planning a changé. Rechargez votre espace.");
    if(result.error)throw result.error;
    return NextResponse.json({saved:true},{headers:{"Cache-Control":"private, no-store"}});
  }catch(error){return apiError(error);}
}

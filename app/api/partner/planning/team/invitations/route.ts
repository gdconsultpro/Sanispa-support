import { createHash, randomBytes, randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSameOrigin } from "@/lib/admin-auth";
import { rateLimit } from "@/lib/client-auth";
import { requirePartnerPlanningOwner } from "@/lib/partner-auth";
import { sendPartnerTeamInvitation } from "@/lib/email";
import { apiError, HttpError, readJson } from "@/lib/http";
const input=z.object({technician_id:z.string().uuid(),name:z.string().trim().min(1).max(100),email:z.string().trim().toLowerCase().email().max(254)}).strict();
const hash=(value:string)=>createHash("sha256").update(value).digest("hex");
const headers={"Cache-Control":"private, no-store"};
export async function POST(request:Request){
  try{
    const {partner,supabase,user}=await requirePartnerPlanningOwner(request);requireSameOrigin(request);
    const fields=input.parse(await readJson(request,1500));
    const origin=process.env.NEXT_PUBLIC_APP_URL;
    if(!origin || !process.env.RESEND_API_KEY)throw new HttpError(503,"L’envoi des invitations est momentanément indisponible.");
    await rateLimit(supabase,`team-invite:${partner.id}`,50,3600);
    await rateLimit(supabase,`team-invite:email:${hash(fields.email)}`,1,60);
    const id=randomUUID(),secret=randomBytes(32).toString("hex");
    const prepared=await supabase.rpc("prepare_partner_team_invitation",{p_id:id,p_partner:partner.id,p_actor:user.id,p_technician:fields.technician_id,p_name:fields.name,p_email:fields.email,p_hash:hash(secret)});
    if(prepared.error?.message==="TECHNICIAN_LINE_LINKED")throw new HttpError(409,"Cette ligne possède déjà un compte. Gérez son rattachement avant de la réutiliser.");
    if(prepared.error?.message==="TECHNICIAN_NOT_FOUND")throw new HttpError(404,"Cette ligne de technicien n’existe plus.");
    if(prepared.error?.message.includes("TECHNICIAN_RETIRED"))throw new HttpError(409,"Cet intervenant a été retiré. Actualisez votre équipe.");
    if(prepared.error)throw prepared.error;
    // The one-time sign-in token is delivered only to the invited address.
    // It is never returned to the company manager or used to change a password.
    const generated=await supabase.auth.admin.generateLink({type:"magiclink",email:fields.email});
    const recipient=generated.data?.user,token=generated.data?.properties?.hashed_token;
    if(generated.error || !recipient || !token || !/^[A-Za-z0-9_-]{32,256}$/.test(token) ||
      (recipient.banned_until && Date.parse(recipient.banned_until)>Date.now()))
      throw new HttpError(503,"L’invitation est préparée mais son envoi n’est pas confirmé. Vérifiez l’adresse et réessayez.");
    const url=new URL("/auth/retour",new URL(origin).origin);
    url.searchParams.set("next","equipe");url.searchParams.set("invitation",id);url.searchParams.set("team_token",secret);
    url.hash=new URLSearchParams({token_hash:token,type:"email"}).toString();
    const delivery=await sendPartnerTeamInvitation({email:fields.email,name:fields.name,company:partner.company_name,url:url.href,key:`team-invite:${id}`});
    if(delivery.skipped)throw new HttpError(503,"L’envoi de l’invitation n’est pas confirmé. Réessayez depuis la liste.");
    const saved=await supabase.rpc("manage_partner_team_invitation",{p_partner:partner.id,p_actor:user.id,p_id:id,p_action:"sent"});
    if(saved.error)throw saved.error;
    return NextResponse.json({sent:true},{headers});
  }catch(error){return apiError(error);}
}
export async function DELETE(request:Request){
  try{
    const {partner,supabase,user}=await requirePartnerPlanningOwner(request);requireSameOrigin(request);
    const {id}=z.object({id:z.string().uuid()}).strict().parse(await readJson(request,200));
    const result=await supabase.rpc("manage_partner_team_invitation",{p_partner:partner.id,p_actor:user.id,p_id:id,p_action:"cancel"});
    if(result.error)throw result.error;
    return NextResponse.json({cancelled:true},{headers});
  }catch(error){return apiError(error);}
}

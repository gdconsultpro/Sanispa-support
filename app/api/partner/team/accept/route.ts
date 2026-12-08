import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSameOrigin } from "@/lib/admin-auth";
import { requireAuthenticatedSession,rateLimit } from "@/lib/client-auth";
import { apiError,HttpError,readJson } from "@/lib/http";
export async function POST(request:Request){
  try{
    requireSameOrigin(request);
    const {user,supabase,accountSpace}=await requireAuthenticatedSession(request);
    if(accountSpace==="admin")throw new HttpError(403,"Utilisez une adresse personnelle de technicien, distincte de l’administration SANISPA.");
    const {invitation,token}=z.object({invitation:z.string().uuid(),token:z.string().regex(/^[a-f0-9]{64}$/)}).strict().parse(await readJson(request,500));
    await rateLimit(supabase,`team-accept:${user.id}`,10,60);
    const result=await supabase.rpc("accept_partner_team_invitation",{p_id:invitation,p_hash:createHash("sha256").update(token).digest("hex"),p_user:user.id,p_email:user.email});
    if(result.error?.message==="INVITATION_INVALID")throw new HttpError(409,"Cette invitation est expirée, annulée ou destinée à une autre adresse. Demandez au responsable de la renvoyer.");
    if(result.error?.message==="ACCOUNT_LINKED_ELSEWHERE" || result.error?.message==="PARTNER_ROLE_CONFLICT")throw new HttpError(409,"Ce compte possède déjà un autre accès professionnel. Votre rattachement existant a été conservé. Contactez votre responsable.");
    if(result.error?.message==="TECHNICIAN_LINE_LINKED")throw new HttpError(409,"Cette ligne du planning possède déjà un compte. Demandez une nouvelle invitation au responsable.");
    if(result.error?.message==="PARTNER_REQUIRED")throw new HttpError(403,"Cette entreprise n’est plus active ou n’est pas encore validée.");
    if(result.error)throw result.error;
    return NextResponse.json({accepted:true},{headers:{"Cache-Control":"private, no-store"}});
  }catch(error){return apiError(error);}
}

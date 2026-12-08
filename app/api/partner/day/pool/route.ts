import { after,NextResponse } from "next/server";
import { z } from "zod";
import { requireSameOrigin } from "@/lib/admin-auth";
import { rateLimit } from "@/lib/client-auth";
import { apiError,HttpError,readJson } from "@/lib/http";
import { requirePartnerPlanner } from "@/lib/partner-auth";
import { processAppointmentConfirmations } from "@/lib/appointment-confirmations";
import { processTechnicianPush,pushConfigured } from "@/lib/technician-push";
const headers={"Cache-Control":"private, no-store"};
const input=z.object({source:z.enum(["private","sanispa"]),id:z.string().uuid(),action:z.enum(["claim","book","release"]),technician_id:z.string().uuid().optional(),
 starts_at:z.string().datetime({offset:true}).optional(),ends_at:z.string().datetime({offset:true}).optional(),expected_at:z.string().datetime({offset:true}).optional(),reason:z.string().trim().min(1).max(300).optional()}).strict();
function poolError(message:string){
 if(/POOL_ITEM_TAKEN|POOL_ITEM_UNAVAILABLE|APPOINTMENT_CHANGED/.test(message))return new HttpError(409,"Cette intervention vient d’être prise ou modifiée. Le panier a été actualisé.");
 if(/FIELD_ACCESS_REQUIRED|FIELD_ASSIGNMENT_REQUIRED|TECHNICIAN_ACCOUNT_REQUIRED/.test(message))return new HttpError(403,"Votre compte doit être rattaché à un intervenant actif de cette entreprise.");
 if(/FIELD_NOT_FOUND/.test(message))return new HttpError(404,"Cette intervention n’est plus disponible.");
 if(/TECHNICIAN_SLOT_OCCUPIED|TECHNICIAN_ABSENT|OUTSIDE_TECHNICIAN_HOURS/.test(message))return new HttpError(409,"Ce créneau est indisponible. Choisissez un autre horaire.");
 if(/INVALID_APPOINTMENT_DURATION/.test(message))return new HttpError(400,"Choisissez une durée comprise entre une minute et douze heures.");
 return null;
}
export async function GET(request:Request){try{
 const {partner,user,supabase}=await requirePartnerPlanner(request);const search=z.string().trim().max(100).parse(new URL(request.url).searchParams.get("search")??"");
 const result=await supabase.rpc("get_partner_work_pool",{p_partner:partner.id,p_actor:user.id,p_search:search});if(result.error)throw poolError(result.error.message)||result.error;
 const lines=await supabase.from("partner_planning_technicians").select("id,name").eq("partner_id",partner.id).eq("active",true).order("name");
 if(lines.error)throw lines.error;
 const events=partner.role==="owner"?await supabase.from("partner_work_claim_events").select("id,source,work_id,event,reason,created_at,technician_id").eq("partner_id",partner.id).order("created_at",{ascending:false}).limit(20):null;
 if(events?.error)throw events.error;
 return NextResponse.json({...result.data,partnerId:partner.id,canChooseTechnician:partner.role==="owner",technicians:partner.role==="owner"?lines.data:[],events:events?.data??[]},{headers});
}catch(error){return apiError(error);}}
export async function POST(request:Request){try{
 const {partner,user,supabase}=await requirePartnerPlanner(request);requireSameOrigin(request);const command=input.parse(await readJson(request,1800));
 if(command.action==="book"&&(!command.starts_at||!command.ends_at))throw new HttpError(400,"Indiquez le créneau du rendez-vous.");
 if(command.action==="release"&&!command.reason)throw new HttpError(400,"Indiquez pourquoi vous remettez l’intervention dans le panier.");
 await rateLimit(supabase,`work-pool:${partner.id}:${user.id}`,50);
 const result=await supabase.rpc("change_partner_work_claim",{p_partner:partner.id,p_actor:user.id,p_source:command.source,p_id:command.id,p_action:command.action,
 p_technician:command.technician_id??null,p_start:command.starts_at??null,p_end:command.ends_at??null,p_expected:command.expected_at??null,p_reason:command.reason??null});
 if(result.error)throw poolError(result.error.message)||result.error;
 if(command.action==="book"&&process.env.RESEND_API_KEY)after(async()=>{try{await processAppointmentConfirmations(partner.id);}catch{console.error("Confirmation de rendez-vous en attente.");}});
 if(pushConfigured())after(async()=>{try{await processTechnicianPush(partner.id);}catch{console.error("Notification technicien en attente.");}});
 return NextResponse.json(result.data,{headers});
}catch(error){return apiError(error);}}

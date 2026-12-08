import { after, NextResponse } from "next/server";
import { z } from "zod";
import { requireSameOrigin } from "@/lib/admin-auth";
import { rateLimit } from "@/lib/client-auth";
import { apiError, HttpError, readJson } from "@/lib/http";
import { requirePartnerPlanner } from "@/lib/partner-auth";
import { processAppointmentConfirmations } from "@/lib/appointment-confirmations";
import { processTechnicianPush, pushConfigured } from "@/lib/technician-push";
const headers={"Cache-Control":"private, no-store"};
const uuid=z.string().uuid();
const input=z.object({
  id:uuid,service_category:z.enum(["sav","installation"]),title:z.string().trim().min(1).max(140),description:z.string().trim().max(2500),
  starts_at:z.string().datetime({offset:true}),ends_at:z.string().datetime({offset:true}),technician_id:uuid.optional(),
  client:z.discriminatedUnion("kind",[
    z.object({kind:z.literal("existing"),id:uuid}).strict(),
    z.object({kind:z.literal("new"),id:uuid,name:z.string().trim().min(1).max(140),phone:z.string().trim().max(35),
      email:z.union([z.literal(""),z.string().trim().email().max(254)]),street:z.string().trim().min(1).max(160),
      postal_code:z.string().regex(/^[0-9]{5}$/),city:z.string().trim().min(1).max(100)}).strict(),
  ]),
}).strict();
export async function GET(request:Request){
  try{
    const {partner,technicianId,supabase}=await requirePartnerPlanner(request);
    if(partner.role!=="owner"&&!technicianId)throw new HttpError(403,"Votre responsable doit d’abord rattacher votre compte à votre ligne de technicien.");
    const search=z.string().trim().max(100).parse(new URL(request.url).searchParams.get("search")??"");
    let clients=supabase.from("partner_private_clients").select("id,name,phone,street,postal_code,city,partner_private_visits(technician_id)")
      .eq("partner_id",partner.id).is("deleted_at",null).order("name").order("id").limit(21);
    if(partner.role!=="owner")clients=clients.eq("partner_private_visits.technician_id",technicianId!).not("partner_private_visits","is",null);
    if(search)clients=clients.ilike("name","%"+search.replace(/[%_\\]/g,"")+"%");
    let lines=supabase.from("partner_planning_technicians").select("id,name").eq("partner_id",partner.id).eq("active",true).order("name");
    if(partner.role!=="owner")lines=lines.eq("id",technicianId!);
    const [contacts,technicians]=await Promise.all([clients,lines]);
    if(contacts.error||technicians.error)throw contacts.error||technicians.error;
    return NextResponse.json({canChooseTechnician:partner.role==="owner",technicians:technicians.data,
      clients:(contacts.data??[]).slice(0,20).map(({id,name,phone,street,postal_code,city})=>({id,name,phone,street,postal_code,city})),more:(contacts.data?.length??0)>20},{headers});
  }catch(error){return apiError(error);}
}
export async function POST(request:Request){
  try{
    const {partner,user,technicianId,supabase}=await requirePartnerPlanner(request);requireSameOrigin(request);
    const command=input.parse(await readJson(request,7000));
    if(partner.role!=="owner"&&(!technicianId||command.technician_id&&command.technician_id!==technicianId))throw new HttpError(403,"Vous pouvez ajouter une intervention uniquement sur votre propre planning.");
    if(partner.role==="owner"&&!command.technician_id)throw new HttpError(400,"Choisissez l’intervenant pour ce rendez-vous.");
    const duration=Date.parse(command.ends_at)-Date.parse(command.starts_at);
    if(duration<60000||duration>43200000)throw new HttpError(400,"Choisissez une durée comprise entre une minute et douze heures.");
    await rateLimit(supabase,`terrain-create:${partner.id}:${user.id}`,30);
    const {client,...visit}=command;
    const result=await supabase.rpc("create_partner_terrain_visit",{p_partner:partner.id,p_actor:user.id,
      p_visit:{...visit,technician_id:partner.role==="owner"?command.technician_id:technicianId},
      p_client_id:client.kind==="existing"?client.id:null,p_contact:client.kind==="new"?{...client,kind:undefined}:null});
    const message=result.error?.message??"";
    if(/TECHNICIAN_SLOT_OCCUPIED|TECHNICIAN_ABSENT|OUTSIDE_TECHNICIAN_HOURS/.test(message))throw new HttpError(409,"Ce créneau est indisponible sur le planning de l’intervenant. Choisissez un autre horaire.");
    if(/TECHNICIAN_ACCOUNT_REQUIRED|FIELD_ASSIGNMENT_REQUIRED|FIELD_ACCESS_REQUIRED/.test(message))throw new HttpError(403,"Votre accès au planning a changé. Rechargez votre espace.");
    if(/CLIENT_NOT_FOUND/.test(message))throw new HttpError(404,"Ce client n’est plus disponible dans vos interventions.");
    if(/CLIENT_ADDRESS_REQUIRED/.test(message))throw new HttpError(400,"Le client doit avoir une adresse complète. Demandez au responsable de compléter sa fiche.");
    if(/CLIENT_ALREADY_EXISTS/.test(message))throw new HttpError(409,"Une fiche existe déjà pour ce client. Demandez à votre responsable de vous affecter son dossier.");
    if(result.error)throw result.error;
    if(process.env.RESEND_API_KEY)after(async()=>{try{await processAppointmentConfirmations(partner.id);}catch{console.error("Confirmation de rendez-vous en attente.");}});
    if(pushConfigured())after(async()=>{try{await processTechnicianPush(partner.id);}catch{console.error("Notification technicien en attente.");}});
    return NextResponse.json({saved:true,id:result.data},{headers});
  }catch(error){return apiError(error);}
}

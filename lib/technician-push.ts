import { z } from "zod";
import { getSupabaseAdmin } from "./supabase";
import { partnerPrivateVisitPath } from "./partner-planner";
import { toFieldPath } from "./partner-interface";
import { sendNotification, type PushSubscription } from "web-push";

export const pushEndpointSchema=z.string().url().max(2048).refine(value=>{
  const url=new URL(value);const host=url.hostname.toLowerCase();
  return url.protocol==="https:" && !url.port && !url.username && !url.password && !url.hash &&
    (host==="fcm.googleapis.com" || host==="updates.push.services.mozilla.com" || host==="push.services.mozilla.com" || host.endsWith(".push.apple.com") || host.endsWith(".notify.windows.com"));
},"Service de notifications non reconnu.");
export const pushSubscriptionSchema=z.object({endpoint:pushEndpointSchema,
  expirationTime:z.number().nullable().optional(),keys:z.object({p256dh:z.string().regex(/^[A-Za-z0-9_-]{87}=$|^[A-Za-z0-9_-]{87}$/),auth:z.string().regex(/^[A-Za-z0-9_-]{22}(==)?$/)}).strict(),
}).strict();
export const pushConfigured=()=>Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
export function pushPayload(delivery:{kind:string;source:string;appointmentId:string}){
  return {title:"SANISPA Support",body:delivery.kind==="assigned"?"Une intervention vous a été affectée.":delivery.kind==="updated"?"Un rendez-vous de votre planning a changé.":"Un rendez-vous a été retiré de votre planning.",
    url:toFieldPath(delivery.kind==="cancelled"?"/partenaire/ma-journee":delivery.source==="sanispa"?"/partenaire/interventions/"+encodeURIComponent(delivery.appointmentId):partnerPrivateVisitPath(delivery.appointmentId)),
    tag:`planning:${delivery.source}:${delivery.appointmentId}`};
}
export async function sendPushSubscription(subscription:PushSubscription,payload:object) {
  pushSubscriptionSchema.parse(subscription);
  return sendNotification(subscription,JSON.stringify(payload),{TTL:3600,timeout:10000,
    vapidDetails:{subject:process.env.VAPID_SUBJECT||"https://support.sani-spa.fr",publicKey:process.env.VAPID_PUBLIC_KEY!,privateKey:process.env.VAPID_PRIVATE_KEY!}});
}
export async function processTechnicianPush(partnerId?:string,transport=sendPushSubscription){
  if(!pushConfigured())return {sent:0,failed:0};
  const supabase=getSupabaseAdmin();
  const jobs=await supabase.rpc("claim_technician_push_jobs",{p_partner:partnerId||null});if(jobs.error)throw jobs.error;
  let sent=0,failed=0;
  for(const job of jobs.data||[]){
    let state="cancelled";
    try{
      const identity=await supabase.auth.admin.getUserById(job.user_id);
      if(identity.error && identity.error.status!==404)throw identity.error;
      const recipient=identity.data?.user;
      const available=Boolean(recipient?.email_confirmed_at && !(recipient.banned_until && Date.parse(recipient.banned_until)>Date.now()));
      const delivery=available ? await supabase.rpc("technician_push_delivery",{p_job:job.id}) : {data:null,error:null};if(delivery.error)throw delivery.error;
      if(delivery.data){
        let retry=false,delivered=false;
        for(const subscription of delivery.data.subscriptions as PushSubscription[]){
          // Validate again before any outbound request, including stored subscriptions.
          const parsed=pushSubscriptionSchema.safeParse(subscription);if(!parsed.success)continue;
          try{
            await transport(subscription,pushPayload(delivery.data));
            delivered=true;
          }catch(error){
            const status=(error as {statusCode?:number}).statusCode;
            if(status===404 || status===410){
              const removed=await supabase.rpc("remove_technician_push_subscription",{p_user:job.user_id,p_endpoint:subscription.endpoint});if(removed.error)throw removed.error;
            }else retry=true;
          }
        }
        state=retry?"pending":delivered?"sent":"cancelled";
      }
    }catch{state="pending";}
    const result=await supabase.rpc("finish_technician_push_job",{p_id:job.id,p_state:state});if(result.error)throw result.error;
    if(state==="sent")sent++;if(state==="pending")failed++;
  }
  return {sent,failed};
}

import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSameOrigin } from "@/lib/admin-auth";
import { requirePartnerPlanner } from "@/lib/partner-auth";
import { apiError,HttpError,readJson } from "@/lib/http";
import { rateLimit } from "@/lib/client-auth";
import { pushConfigured,pushEndpointSchema,pushSubscriptionSchema,sendPushSubscription } from "@/lib/technician-push";
const headers={"Cache-Control":"private, no-store"};
async function technician(request:Request){const context=await requirePartnerPlanner(request);if(context.partner.role!=="technician")throw new HttpError(403,"Cette activation est réservée aux techniciens.");return context;}
export async function GET(request:Request){try{await technician(request);return NextResponse.json({available:pushConfigured(),publicKey:pushConfigured()?process.env.VAPID_PUBLIC_KEY:null},{headers});}catch(error){return apiError(error);}}
export async function POST(request:Request){try{
  const {supabase,user,sessionId}=await technician(request);requireSameOrigin(request);
  if(!pushConfigured())throw new HttpError(503,"Les notifications ne sont pas encore configurées.");
  if(!sessionId)throw new HttpError(401,"Reconnectez-vous pour activer les notifications.");
  await rateLimit(supabase,`push-subscribe:${user.id}`,20,3600);
  const input=await readJson(request,4000);
  if(input && typeof input === "object" && "action" in input) {
    const {endpoint}=z.object({action:z.literal("status"),endpoint:pushEndpointSchema}).strict().parse(input);
    const result=await supabase.rpc("technician_push_subscription_active",{p_user:user.id,p_session:sessionId,p_endpoint:endpoint});if(result.error)throw result.error;
    return NextResponse.json({enabled:result.data===true},{headers});
  }
  const subscription=pushSubscriptionSchema.parse(input);
  const result=await supabase.rpc("save_technician_push_subscription",{p_user:user.id,p_session:sessionId,p_endpoint:subscription.endpoint,p_p256dh:subscription.keys.p256dh,p_auth:subscription.keys.auth});
  if(result.error)throw result.error;
  let testSent=false;
  try { await sendPushSubscription(subscription,{title:"SANISPA Support",body:"Les notifications sont activées sur ce téléphone.",url:"/partenaire/ma-journee",tag:"sanispa-push-test"});testSent=true; } catch { /* The saved subscription remains available for the next appointment. */ }
  return NextResponse.json({enabled:true,testSent},{headers});
}catch(error){return apiError(error);}}
export async function DELETE(request:Request){try{
  const {supabase,user}=await technician(request);requireSameOrigin(request);
  const {endpoint}=z.object({endpoint:pushEndpointSchema}).strict().parse(await readJson(request,2500));
  const result=await supabase.rpc("remove_technician_push_subscription",{p_user:user.id,p_endpoint:endpoint});if(result.error)throw result.error;
  return NextResponse.json({enabled:false},{headers});
}catch(error){return apiError(error);}}

import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { apiError } from "@/lib/http";
import { processAppointmentConfirmations } from "@/lib/appointment-confirmations";
import { processTechnicianPush } from "@/lib/technician-push";
export async function POST(request:Request){
  const secret=process.env.APPOINTMENT_CRON_SECRET;
  const timestamp=request.headers.get("x-sanispa-timestamp")||"";
  const signature=request.headers.get("x-sanispa-signature")||"";
  const fresh=/^\d{10}$/.test(timestamp) && Math.abs(Date.now()/1000-Number(timestamp))<=60;
  const expected=secret?createHmac("sha256",secret).update(`sanispa-appointments:${timestamp}`).digest("hex"):"";
  if(!secret || !fresh || !/^[a-f0-9]{64}$/.test(signature) || !timingSafeEqual(Buffer.from(signature,"hex"),Buffer.from(expected,"hex")))
    return NextResponse.json({error:"Accès refusé"},{status:401});
  try{
    const emails=await processAppointmentConfirmations();const push=await processTechnicianPush();
    return NextResponse.json({emails,push},{headers:{"Cache-Control":"no-store"}});
  }catch(error){return apiError(error);}
}
export const GET=POST;

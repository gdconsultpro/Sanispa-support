import { NextResponse } from "next/server";
import { apiError } from "@/lib/http";
import { processAppointmentConfirmations } from "@/lib/appointment-confirmations";
import { processTechnicianPush } from "@/lib/technician-push";
export async function POST(request:Request){
  if(!process.env.APPOINTMENT_CRON_SECRET || request.headers.get("authorization")!==`Bearer ${process.env.APPOINTMENT_CRON_SECRET}`)
    return NextResponse.json({error:"Accès refusé"},{status:401});
  try{
    const emails=await processAppointmentConfirmations();const push=await processTechnicianPush();
    return NextResponse.json({emails,push},{headers:{"Cache-Control":"no-store"}});
  }catch(error){return apiError(error);}
}
export const GET=POST;

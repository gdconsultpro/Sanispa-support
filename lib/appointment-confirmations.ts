import { processNotifications } from "./notifications";
/** Scoped by company after an appointment change; future jobs remain queued. */
export async function processAppointmentConfirmations(partnerId?:string){
  const prefix=partnerId?`appointment:${partnerId}:`:"appointment:";
  let sent=0,failed=0;
  for(let page=0;page<5;page++){
    const result=await processNotifications(prefix);sent+=result.sent;failed+=result.failed;
    if(result.sent+result.failed===0)break;
  }
  return {sent,failed};
}

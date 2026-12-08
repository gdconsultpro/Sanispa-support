"use client";
import {useEffect,useRef} from "react";
import {getSupabaseBrowser} from "@/lib/supabase-browser";
export function usePartnerPoolRefresh(partnerId:string|undefined,enabled:boolean,refresh:()=>void){
 const callback=useRef(refresh);callback.current=refresh;
 useEffect(()=>{
  if(!partnerId||!enabled)return;
  const client=getSupabaseBrowser();let timer:ReturnType<typeof setTimeout>|undefined;
  const channel=client.channel("pool:"+partnerId).on("postgres_changes",{event:"*",schema:"public",table:"partner_pool_revisions",filter:"partner_id=eq."+partnerId},()=>{
   if(document.visibilityState!=="visible")return;clearTimeout(timer);timer=setTimeout(()=>callback.current(),250);
  }).subscribe();
  return()=>{clearTimeout(timer);void client.removeChannel(channel);};
 },[partnerId,enabled]);
}

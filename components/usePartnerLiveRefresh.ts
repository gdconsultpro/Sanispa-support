"use client";
import { useEffect, type Dispatch, type SetStateAction } from "react";
/** Re-check server-scoped data automatically; no additional database exposure. */
export function usePartnerLiveRefresh(refresh:Dispatch<SetStateAction<number>>,enabled=true) {
  useEffect(()=>{
    if(!enabled)return;
    function update(){if(document.visibilityState==="visible")refresh(value=>value+1);}
    function pushed(event:MessageEvent){if(event.data?.type==="SANISPA_PLANNING_CHANGED")update();}
    navigator.serviceWorker?.addEventListener("message",pushed);
    const timer=window.setInterval(update,60000);
    window.addEventListener("focus",update);document.addEventListener("visibilitychange",update);
    return()=>{navigator.serviceWorker?.removeEventListener("message",pushed);window.clearInterval(timer);window.removeEventListener("focus",update);document.removeEventListener("visibilitychange",update);};
  },[refresh,enabled]);
}

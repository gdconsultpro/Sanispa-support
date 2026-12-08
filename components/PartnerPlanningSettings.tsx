"use client";
import {useEffect,useState} from "react";
import {PartnerPlanningResources} from "./PartnerPlanningResources";
import {plannerRequest} from "@/lib/partner-planner-browser";
import {planningResourcesPath,type PlanningResources} from "@/lib/partner-availability";
import {partnerAuthError} from "@/lib/partner-browser";
export function PartnerPlanningSettings(){
 const [resources,setResources]=useState<PlanningResources|null>(null),[error,setError]=useState(""),[revision,setRevision]=useState(0);
 useEffect(()=>{const controller=new AbortController();void plannerRequest(planningResourcesPath,{signal:controller.signal}).then(data=>{if(data&&!controller.signal.aborted){setResources(data);setError("");}}).catch(cause=>{if(!controller.signal.aborted)setError(partnerAuthError(cause));});return()=>controller.abort();},[revision]);
 return <PartnerPlanningResources resources={resources} error={error} onChange={()=>setRevision(value=>value+1)}/>;
}

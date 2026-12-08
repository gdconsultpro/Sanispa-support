"use client";
import { useRef, useState } from "react";
import { Button } from "./Button";
import { plannerRequest } from "@/lib/partner-planner-browser";
import { parisDateTime } from "@/lib/partner-availability";
import { shiftPartnerDay } from "@/lib/partner-day";
import { partnerAuthError } from "@/lib/partner-browser";
const fieldClass="mt-1 w-full min-w-0 border border-sanispa-line bg-white px-3 py-2 text-base text-sanispa-blue";
export function PartnerPersonalAbsences({day,onSaved,onEditing}:{day:string;onSaved:(day:string)=>void;onEditing:(editing:boolean)=>void}){
  const [open,setOpen]=useState(false),[saving,setSaving]=useState(false),[allDay,setAllDay]=useState(false);
  const requestId=useRef<string|null>(null);
  const [error,setError]=useState("");
  function toggle(value:boolean){if(!value)requestId.current=null;setOpen(value);setError("");onEditing(value);}
  if(!open)return <Button type="button" variant="secondary" onClick={()=>toggle(true)}>Ajouter une indisponibilité</Button>;
  return <form className="my-4 grid gap-3 border border-sanispa-line bg-white p-4" aria-label="Nouvelle indisponibilité" onSubmit={async event=>{
    event.preventDefault();const fields=new FormData(event.currentTarget);setError("");
    try{
      const starts=allDay?String(fields.get("day"))+"T00:00":String(fields.get("start"));
      const ends=allDay?shiftPartnerDay(String(fields.get("day")),1)+"T00:00":String(fields.get("end"));
      const starts_at=parisDateTime(starts),ends_at=parisDateTime(ends);
      if(starts_at>=ends_at)throw new Error("La fin doit être après le début de l’indisponibilité.");
      setSaving(true);
      await plannerRequest("/api/partner/day/absences",{payload:{action:"save",id:requestId.current??(requestId.current=crypto.randomUUID()),starts_at,ends_at,label:String(fields.get("label")||"")}});
      toggle(false);onSaved(starts.slice(0,10));
    }catch(cause){setError(partnerAuthError(cause));}finally{setSaving(false);}
  }}>
    <h2 className="text-lg font-bold">Nouvelle indisponibilité</h2>
    <p className="text-sm">Visible par le responsable. Ce créneau sera bloqué pour les interventions SAV et les installations.</p>
    <label className="flex items-center gap-2"><input type="checkbox" checked={allDay} disabled={saving} onChange={event=>setAllDay(event.target.checked)} />Journée entière</label>
    {allDay?<label>Date<input className={fieldClass} type="date" name="day" defaultValue={day} required disabled={saving}/></label>:<div className="grid gap-3 sm:grid-cols-2">
      <label>Début (heure de Paris)<input className={fieldClass} type="datetime-local" name="start" defaultValue={day+"T08:00"} required disabled={saving}/></label>
      <label>Fin (heure de Paris)<input className={fieldClass} type="datetime-local" name="end" defaultValue={day+"T18:00"} required disabled={saving}/></label>
    </div>}
    <label>Libellé facultatif (visible par le responsable)<input className={fieldClass} name="label" maxLength={100} disabled={saving} placeholder="Indisponible"/></label>
    {error?<p role="alert" className="text-red-800">{error}</p>:null}
    <div className="flex flex-wrap gap-2"><Button type="submit" disabled={saving}>{saving?"Enregistrement…":"Bloquer ce créneau"}</Button><Button type="button" variant="secondary" disabled={saving} onClick={()=>toggle(false)}>Annuler</Button></div>
  </form>;
}

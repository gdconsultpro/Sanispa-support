"use client";
import Link from "next/link";
import { useEffect,useState,type FormEvent } from "react";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/Button";
import { plannerRequest } from "@/lib/partner-planner-browser";
import { partnerAuthError } from "@/lib/partner-browser";
import { parisDateTime,planningLocalParts } from "@/lib/partner-availability";

type Options={canChooseTechnician:boolean;technicians:{id:string;name:string}[];clients:{id:string;name:string;phone:string;street:string;postal_code:string;city:string}[];more:boolean};
export default function NewTerrainVisit(){
  const [options,setOptions]=useState<Options|null>(null),[search,setSearch]=useState(""),[mode,setMode]=useState<"existing"|"new">("existing");
  const [line,setLine]=useState(""),[client,setClient]=useState(""),[category,setCategory]=useState<"sav"|"installation">("sav");
  const [error,setError]=useState(""),[saving,setSaving]=useState(false),[ids]=useState(()=>({visit:crypto.randomUUID(),client:crypto.randomUUID()}));
  const [slot]=useState(()=>{const p=planningLocalParts(new Date().toISOString());return {day:p.day,time:"09:00"};});
  useEffect(()=>{
    const controller=new AbortController();const timer=setTimeout(()=>{
      void plannerRequest("/api/partner/day/visits?search="+encodeURIComponent(search),{signal:controller.signal}).then((data:Options|null)=>{
        if(!data||controller.signal.aborted)return;setOptions(data);setLine(current=>current||(data.technicians.length===1?data.technicians[0].id:""));
      }).catch(cause=>{if(!controller.signal.aborted)setError(partnerAuthError(cause));});
    },200);return()=>{clearTimeout(timer);controller.abort();};
  },[search]);
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(saving)return;const form=new FormData(event.currentTarget);const value=(name:string)=>String(form.get(name)||"").trim();setError("");
    try{
      const starts=parisDateTime(value("date")+"T"+value("time"));const duration=Number(value("duration"));
      if(!starts||!Number.isFinite(Date.parse(starts))||!Number.isInteger(duration)||duration<1||duration>720)throw new Error("Vérifiez la date, l’heure et la durée du rendez-vous.");
      setSaving(true);
      const result=await plannerRequest("/api/partner/day/visits",{payload:{id:ids.visit,service_category:category,title:value("title"),description:value("description"),
        starts_at:starts,ends_at:new Date(Date.parse(starts)+duration*60000).toISOString(),...(options?.canChooseTechnician?{technician_id:line}:{}),
        client:mode==="existing"?{kind:"existing",id:client}:{kind:"new",id:ids.client,name:value("name"),phone:value("phone"),email:value("email"),street:value("street"),postal_code:value("postal_code"),city:value("city")}}});
      if(result?.saved)window.location.assign("/terrain/interventions/privees/"+result.id);
    }catch(cause){setError(partnerAuthError(cause));}finally{setSaving(false);}
  }
  const selected=options?.clients.find(item=>item.id===client);
  return <AppShell compact><Link href="/terrain" className="font-bold underline">← Mon planning terrain</Link><h1 className="mb-5 mt-4 text-3xl font-bold">Créer une intervention</h1>
    {!options&&!error?<p role="status">Chargement de vos clients et de votre planning…</p>:null}
    {error?<p role="alert" className="mb-4 border border-red-200 bg-red-50 p-4 text-red-800">{error}</p>:null}
    {options?<form className="terrain-form" onSubmit={submit}><fieldset disabled={saving} className="grid min-w-0 gap-5">
      <section><h2 className="text-xl font-bold">Le client</h2><div className="terrain-choice" role="group" aria-label="Choix du client"><button type="button" aria-pressed={mode==="existing"} onClick={()=>setMode("existing")}>Client déjà suivi</button><button type="button" aria-pressed={mode==="new"} onClick={()=>setMode("new")}>Nouveau client</button></div>
        {mode==="existing"?<div className="grid gap-3"><label>Rechercher un client<input type="search" value={search} onChange={event=>setSearch(event.target.value)} placeholder="Nom du client" maxLength={100}/></label>
          <label>Client<select value={client} onChange={event=>setClient(event.target.value)} required><option value="">Sélectionner un client</option>{options.clients.map(item=><option key={item.id} value={item.id}>{item.name} · {item.city}</option>)}</select></label>
          {selected?<p className="text-sm text-sanispa-steel">{selected.street}, {selected.postal_code} {selected.city}</p>:null}
          {!options.clients.length?<p className="text-sm">Aucun client trouvé. Vous pouvez ajouter un nouveau client.</p>:null}{options.more?<p className="text-sm">Précisez le nom pour retrouver d’autres clients.</p>:null}
        </div>:<div className="terrain-form-grid"><label>Nom du client<input name="name" autoComplete="name" required maxLength={140}/></label><label>Téléphone<input name="phone" type="tel" autoComplete="tel" maxLength={35}/></label>
          <label className="sm:col-span-2">Adresse<input name="street" autoComplete="street-address" required maxLength={160}/></label><label>Code postal<input name="postal_code" autoComplete="postal-code" inputMode="numeric" pattern="[0-9]{5}" required maxLength={5}/></label><label>Ville<input name="city" autoComplete="address-level2" required maxLength={100}/></label>
          <label className="sm:col-span-2">E-mail du client (facultatif)<input name="email" autoComplete="email" type="email" maxLength={254}/></label></div>}
      </section>
      <section><h2 className="mb-4 text-xl font-bold">L’intervention</h2><div className="terrain-form-grid"><label>Type<select value={category} onChange={event=>setCategory(event.target.value as typeof category)}><option value="sav">Intervention SAV</option><option value="installation">Installation et mise en service</option></select></label>
        <label>Intitulé<input name="title" key={category} defaultValue={category==="sav"?"Intervention SAV":"Installation et mise en service"} required maxLength={140}/></label><label className="sm:col-span-2">Motif et informations utiles<textarea name="description" rows={4} maxLength={2500}/></label></div></section>
      <section><h2 className="mb-4 text-xl font-bold">Le rendez-vous</h2><div className="terrain-form-grid"><label>Date<input name="date" type="date" defaultValue={slot.day} min="1900-01-01" max="2099-12-31" required/></label><label>Heure prévue<input name="time" type="time" defaultValue={slot.time} required/></label>
        <label>Durée en minutes<input name="duration" type="number" min={1} max={720} step={1} defaultValue={60} required/></label>
        {options.canChooseTechnician?<label>Intervenant<select value={line} onChange={event=>setLine(event.target.value)} required><option value="">Choisir un intervenant</option>{options.technicians.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>:<div><p className="text-sm font-bold">Votre planning</p><p className="mt-2">{options.technicians[0]?.name||"Compte à rattacher au planning"}</p></div>}
        </div><p className="mt-4 text-xs text-sanispa-steel">Horaires de Paris. Si le client a une adresse e-mail enregistrée, la confirmation habituelle du rendez-vous s’applique.</p></section>
      <Button type="submit" disabled={saving||!options.technicians.length}>{saving?"Enregistrement…":"Créer et ajouter au planning"}</Button>
    </fieldset></form>:null}
  </AppShell>;
}

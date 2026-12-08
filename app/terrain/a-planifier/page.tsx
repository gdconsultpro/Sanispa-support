"use client";
import {useEffect,useState,type FormEvent} from "react";
import {AppShell} from "@/components/AppShell";
import {Button,ButtonLink} from "@/components/Button";
import {usePartnerLiveRefresh} from "@/components/usePartnerLiveRefresh";
import {usePartnerPoolRefresh} from "@/components/usePartnerPoolRefresh";
import {plannerRequest,PlannerRequestError} from "@/lib/partner-planner-browser";
import {partnerAuthError} from "@/lib/partner-browser";
import {parisDateTime,planningLocalParts} from "@/lib/partner-availability";

type Item={source:"private"|"sanispa";id:string;title:string;description:string;service_category:string;customer:string;phone:string|null;address:string;technician_id:string|null;technician:string|null;version:string;reference:string|null};
type Pool={partnerId:string;scope:string;canChooseTechnician:boolean;technicians:{id:string;name:string}[];available:Item[];mine:Item[];more:boolean;events:{id:string;event:string;reason:string|null;technician_id:string|null;created_at:string}[]};
export default function SharedWorkPool(){
 const [pool,setPool]=useState<Pool|null>(null),[tab,setTab]=useState<"available"|"mine">("available"),[search,setSearch]=useState(""),[line,setLine]=useState("");
 const [revision,setRevision]=useState(0),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const [opened,setOpened]=useState<Item|null>(null),[booking,setBooking]=useState<Item|null>(null),[release,setRelease]=useState<Item|null>(null);
 const locked=Boolean(busy||booking||release);usePartnerLiveRefresh(setRevision,!locked);usePartnerPoolRefresh(pool?.partnerId,!locked,()=>setRevision(value=>value+1));
 useEffect(()=>{const controller=new AbortController();const timer=setTimeout(()=>{void plannerRequest("/api/partner/day/pool?search="+encodeURIComponent(search),{signal:controller.signal}).then((data:Pool|null)=>{
  if(!data||controller.signal.aborted)return;setPool(data);setLine(current=>current||(data.technicians.length===1?data.technicians[0].id:""));
 }).catch(cause=>{if(!controller.signal.aborted)setError(partnerAuthError(cause));});},200);return()=>{clearTimeout(timer);controller.abort();};},[search,revision]);
 async function act(item:Item,action:"claim"|"book"|"release",extra:object={}){
  if(busy)return;setBusy(true);setError("");setNotice("");try{
   const result=await plannerRequest("/api/partner/day/pool",{payload:{source:item.source,id:item.id,action,...(pool?.canChooseTechnician?{technician_id:item.technician_id||line}:{}),...extra}});
   if(!result?.saved)return;setOpened(null);setRelease(null);setBooking(null);
   setNotice(action==="claim"?"Intervention prise. Elle est réservée sur votre ligne et retirée du panier commun.":action==="book"?"Rendez-vous ajouté au planning.":"Intervention remise dans le panier commun. Le responsable peut suivre cette action.");
   if(action==="claim")setTab("mine");setRevision(value=>value+1);
  }catch(cause){setError(partnerAuthError(cause));if(cause instanceof PlannerRequestError&&[404,409].includes(cause.status)){setOpened(null);setRevision(value=>value+1);}}finally{setBusy(false);}
 }
 function book(event:FormEvent<HTMLFormElement>){event.preventDefault();if(!booking)return;const form=new FormData(event.currentTarget);try{
  const starts=parisDateTime(String(form.get("date"))+"T"+String(form.get("time")));const duration=Number(form.get("duration"));
  if(!Number.isInteger(duration)||duration<1||duration>720)throw new Error("Choisissez une durée comprise entre une minute et douze heures.");
  void act(booking,"book",{starts_at:starts,ends_at:new Date(Date.parse(starts)+duration*60000).toISOString(),expected_at:booking.version});
 }catch(cause){setError(partnerAuthError(cause));}}
 const items=pool?.[tab]??[];const today=planningLocalParts(new Date().toISOString()).day;
 return <AppShell compact><div className="mb-5 flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-widest text-sanispa-steel">Équipe</p><h1 className="text-3xl font-bold">À planifier</h1></div><ButtonLink href="/terrain/interventions/nouvelle">Créer une intervention</ButtonLink></div>
  <div className="terrain-choice" role="group" aria-label="Panier d’interventions"><button type="button" disabled={locked} aria-pressed={tab==="available"} onClick={()=>setTab("available")}>Panier commun {pool?"· "+pool.available.length:""}</button><button type="button" disabled={locked} aria-pressed={tab==="mine"} onClick={()=>setTab("mine")}>{pool?.scope==="team"?"Prises par l’équipe":"Mes interventions prises"} {pool?"· "+pool.mine.length:""}</button></div>
  <p className="mb-4 text-sm text-sanispa-steel">{tab==="available"?"Prenez une intervention pour la réserver, puis choisissez son créneau.":"Ces interventions sont affectées à un intervenant et attendent un créneau."}</p>
  <label className="mb-5 block text-sm font-bold">Rechercher<input className="mt-1 min-h-12 w-full border border-sanispa-line bg-white px-3 text-base font-normal" type="search" value={search} disabled={locked} maxLength={100} onChange={event=>setSearch(event.target.value)} placeholder="Client, ville, référence ou intervention"/></label>
  {pool?.canChooseTechnician&&tab==="available"?<label className="mb-5 block text-sm font-bold">Prendre pour l’intervenant<select className="mt-1 min-h-12 w-full border border-sanispa-line bg-white px-3 text-base" value={line} onChange={event=>setLine(event.target.value)} disabled={locked} required><option value="">Choisir un intervenant</option>{pool.technicians.map(person=><option key={person.id} value={person.id}>{person.name}</option>)}</select></label>:null}
  {notice?<p role="status" className="mb-4 border border-emerald-200 bg-emerald-50 p-4 text-emerald-900">{notice}</p>:null}{error?<p role="alert" className="mb-4 border border-red-200 bg-red-50 p-4 text-red-800">{error}</p>:null}
  {booking?<form onSubmit={book} className="terrain-form mb-5"><section><h2 className="text-xl font-bold">Planifier · {booking.customer}</h2><p className="mb-4 text-sm">{booking.title} · {booking.technician||"Votre planning"}</p><fieldset disabled={busy} className="terrain-form-grid"><label>Date<input name="date" type="date" defaultValue={today} required/></label><label>Heure<input name="time" type="time" defaultValue="09:00" required/></label><label>Durée en minutes<input name="duration" type="number" min={1} max={720} step={1} defaultValue={60} required/></label><div className="flex flex-wrap items-end gap-2"><Button type="submit">Ajouter au planning</Button><Button type="button" variant="secondary" onClick={()=>setBooking(null)}>Fermer</Button></div></fieldset></section></form>:null}
  {release?<form className="terrain-form mb-5" onSubmit={event=>{event.preventDefault();void act(release,"release",{reason:String(new FormData(event.currentTarget).get("reason")||"")});}}><section><h2 className="text-xl font-bold">Remettre {release.customer} dans le panier</h2><label className="my-3">Motif<textarea name="reason" rows={3} minLength={1} maxLength={300} required/></label><div className="flex gap-2"><Button disabled={busy} type="submit">Confirmer la remise à disposition</Button><Button disabled={busy} type="button" variant="secondary" onClick={()=>setRelease(null)}>Garder l’intervention</Button></div></section></form>:null}
  {!pool&&!error?<p role="status">Chargement du panier…</p>:null}
  {pool?<ul className="grid gap-4">{items.map(item=><li key={item.source+item.id} className="border border-sanispa-line bg-white p-5"><button type="button" className="w-full text-left" aria-expanded={opened?.id===item.id&&opened.source===item.source} onClick={()=>setOpened(opened?.id===item.id&&opened.source===item.source?null:item)}><h2 className="text-xl font-bold">{item.customer}</h2><p className="mt-1 font-semibold">{item.title}</p><p className="mt-2 text-sm">{item.address}</p>{item.reference?<p className="mt-1 text-xs">{item.reference}</p>:null}{item.technician?<p className="mt-2 text-sm font-bold">Affectée à {item.technician}</p>:null}<span className="mt-3 inline-block text-sm font-bold underline">Voir le détail</span></button>
   {opened?.id===item.id&&opened.source===item.source?<div className="mt-4 border-t border-sanispa-line pt-4"><p className="whitespace-pre-wrap text-sm">{item.description||"Aucune précision complémentaire."}</p>{item.phone?<a className="mt-2 inline-flex min-h-11 items-center font-bold underline" href={"tel:"+item.phone.replace(/[^+\d]/g,"")}>Appeler le client</a>:null}</div>:null}
   <div className="mt-4 flex flex-wrap gap-2">{tab==="available"?<Button type="button" disabled={busy||Boolean(pool.canChooseTechnician&&!line)} onClick={()=>void act(item,"claim")}>Prendre l’intervention</Button>:<><Button type="button" disabled={busy} onClick={()=>{setBooking(item);setRelease(null);setError("");}}>Choisir le créneau</Button><Button type="button" variant="secondary" disabled={busy} onClick={()=>{setRelease(item);setBooking(null);setError("");}}>Remettre dans le panier</Button></>}</div>
  </li>)}</ul>:null}
  {pool&&!items.length?<p className="border border-sanispa-line bg-white p-5">{tab==="available"?"Aucune intervention disponible dans le panier commun.":"Aucune intervention prise à planifier."}</p>:null}
  {pool?.more?<p className="mt-4 text-sm">Précisez la recherche pour retrouver d’autres interventions.</p>:null}
  {pool?.events.length?<details className="mt-6 border border-sanispa-line bg-white p-4"><summary className="font-bold">Activité de l’équipe</summary><ul className="mt-3 space-y-3 text-sm">{pool.events.map(event=><li key={event.id}><strong>{event.event==="claimed"?"Intervention prise":event.event==="scheduled"?"Intervention planifiée":"Intervention remise dans le panier"}</strong> · {pool.technicians.find(person=>person.id===event.technician_id)?.name||"Intervenant"}<p>{new Date(event.created_at).toLocaleString("fr-FR")}{event.reason?" · "+event.reason:""}</p></li>)}</ul></details>:null}
 </AppShell>;
}

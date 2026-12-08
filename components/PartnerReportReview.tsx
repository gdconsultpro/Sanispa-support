"use client";
import {useEffect,useState} from "react";
import {Button} from "./Button";
import {plannerRequest,plannerDownload} from "@/lib/partner-planner-browser";
import {partnerAuthError} from "@/lib/partner-browser";
import {downloadBlob} from "@/lib/download";
import {fieldForms,fieldChoices} from "@/lib/partner-field-forms";
import type {FieldReport} from "@/lib/partner-field";
import type {ReportReview} from "@/lib/partner-report-review";
const input="focus-ring mt-1 block min-h-11 w-full border border-sanispa-line bg-white p-2 text-base font-normal";
export function PartnerReportReview({base,report}:{base:string;report:FieldReport}){
 const [open,setOpen]=useState(false),[reviews,setReviews]=useState<ReportReview[]|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false),[revision,setRevision]=useState(0),[correcting,setCorrecting]=useState(false);
 useEffect(()=>{if(!open)return;const controller=new AbortController();void plannerRequest(base+"?review="+report.id,{signal:controller.signal}).then(result=>{if(result&&!controller.signal.aborted)setReviews(result.reviews);}).catch(cause=>{if(!controller.signal.aborted)setError(partnerAuthError(cause));});return()=>controller.abort();},[base,report.id,open,revision]);
 const [operation,setOperation]=useState(()=>crypto.randomUUID());
 const current={...report,...reviews?.filter(row=>row.content).at(-1)?.content};
 async function correctedPdf(){setBusy(true);setError("");try{const blob=await plannerDownload(base+"?rapport="+report.id+"&version=reviewed");if(blob)downloadBlob(blob,"rapport-version-corrigee.pdf");}catch(cause){setError(partnerAuthError(cause));}finally{setBusy(false);}}
 return <details className="mt-4 border-t border-sanispa-line pt-3" onToggle={event=>setOpen(event.currentTarget.open)}><summary className="focus-ring min-h-11 cursor-pointer font-bold">Gestion du rapport · corrections et commentaires</summary>
 <p className="my-2 text-sm">Le rapport et la signature d’origine sont conservés. Une correction produit une version distincte, sans reprendre la signature initiale.</p>
 {error?<div><p role="alert" className="text-red-800">{error}</p><button type="button" className="min-h-11 underline" onClick={()=>{setRevision(value=>value+1);setError("");}}>Actualiser l’historique</button></div>:null}
 {!reviews?<p role="status">Chargement de l’historique…</p>:<>
 <div className="flex flex-wrap gap-3"><Button type="button" variant="secondary" disabled={busy} onClick={()=>setCorrecting(value=>!value)}>{correcting?"Commenter seulement":"Corriger le contenu"}</Button>{reviews.length?<Button type="button" variant="secondary" disabled={busy} onClick={()=>void correctedPdf()}>Télécharger la version corrigée</Button>:null}</div>
 <form key={revision+":"+correcting} className="mt-3 space-y-3" onSubmit={async event=>{
 event.preventDefault();if(busy)return;const form=new FormData(event.currentTarget);const operation=String(form.get("operation"));
 let content=null;if(correcting){const answers=current.details?Object.fromEntries(fieldForms[current.details.template].fields.map(field=>[field.key,String(form.get("answer:"+field.key)??"")])):null;
 content={performed_at:current.performed_at,findings:String(form.get("findings")??current.findings),actions:String(form.get("actions")??current.actions),next_steps:String(form.get("next_steps")),details:current.details?{template:current.details.template,answers}:null};}
 setBusy(true);setError("");try{const saved=await plannerRequest(base,{payload:{action:"reviewReport",operation,report:report.id,expected:reviews.at(-1)?.revision??0,content,comment:String(form.get("comment")??""),visibility:String(form.get("visibility")),reason:String(form.get("reason"))}});if(saved){setRevision(value=>value+1);setOperation(crypto.randomUUID());setCorrecting(false);}}catch(cause){setError(partnerAuthError(cause));}finally{setBusy(false);}
 }}>
 <input type="hidden" name="operation" defaultValue={operation}/>
 <fieldset disabled={busy} className="space-y-3">
 {correcting?<>{current.details?fieldForms[current.details.template].fields.map(field=><label key={field.key} className="block text-sm font-bold">{field.label}{field.type==="choice"?<select name={"answer:"+field.key} defaultValue={current.details!.answers[field.key]} className={input} required={!field.optional}>{(field.options??fieldChoices).map(choice=><option key={choice}>{choice}</option>)}</select>:<textarea name={"answer:"+field.key} defaultValue={current.details!.answers[field.key]} className={input} required={!field.optional} maxLength={field.type==="text"?180:5000} rows={2}/>}</label>):([['findings','Constat'],['actions','Travaux et contrôles']] as const).map(([name,label])=><label className="block text-sm font-bold" key={name}>{label}<textarea name={name} defaultValue={current[name]} required maxLength={5000} rows={3} className={input}/></label>)}
 <label className="block text-sm font-bold">Suite à donner<textarea name="next_steps" defaultValue={current.next_steps} required maxLength={3000} rows={2} className={input}/></label></>:null}
 <label className="block text-sm font-bold">Commentaire<textarea name="comment" required={!correcting} maxLength={3000} rows={2} className={input}/></label>
 <label className="block text-sm font-bold">Visibilité du commentaire<select name="visibility" className={input}><option value="internal">Interne à l’entreprise</option><option value="customer">Destiné au client · inclus dans la version corrigée</option></select></label>
 <label className="block text-sm font-bold">Motif de la modification ou du commentaire<input name="reason" required maxLength={500} className={input}/></label>
 <Button type="submit">{busy?"Enregistrement…":"Enregistrer dans l’historique"}</Button></fieldset></form>
 <h3 className="mt-4 font-bold">Historique · {reviews.length} ajout(s)</h3><ol className="divide-y divide-sanispa-line">{reviews.map(row=><li key={row.id} className="py-3 text-sm"><p className="font-bold">Version {row.revision} · {new Date(row.created_at).toLocaleString('fr-FR')} · {row.actor_label}</p><p className="break-all text-xs">Auteur : {row.actor_id}</p><p>{row.reason}</p>{row.content?<details><summary className="min-h-11 cursor-pointer underline">Contenu de cette correction</summary><dl>{row.content.details?fieldForms[row.content.details.template].fields.map(field=><div key={field.key}><dt className="font-bold">{field.label}</dt><dd className="whitespace-pre-wrap">{row.content!.details!.answers[field.key]}</dd></div>):<><dt>Constat</dt><dd>{row.content.findings}</dd><dt>Travaux</dt><dd>{row.content.actions}</dd></>}<dt className="font-bold">Suite à donner</dt><dd>{row.content.next_steps}</dd></dl></details>:null}{row.comment?<p className="mt-2 whitespace-pre-wrap"><strong>{row.visibility==='internal'?'Interne':'Client'} :</strong> {row.comment}</p>:null}</li>)}</ol>
 </>}
 </details>;
}

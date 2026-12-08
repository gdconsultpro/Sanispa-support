"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "./AppShell";
import { BackLink } from "./BackLink";
import { Button } from "./Button";
import { DiagnosticQuestion } from "./DiagnosticQuestion";
import { DraftSave } from "./DraftSave";
import { Field } from "./Field";
import { OptionalSpaAccount } from "./OptionalSpaAccount";
import { spaPartsShopLink } from "./ShopLinks";
import { SpaActionCard } from "./SpaActionCard";
import { StepHeader } from "./StepHeader";
import { DiagnosticSummary } from "./Summary";
import { updateDiagnosticAnswer } from "@/lib/diagnostic-answers";
import { validateGuestDeclaration } from "@/lib/guest-declaration";
import { spaAccessQuestion } from "@/lib/questions";
import { writeDraft } from "@/lib/storage";
import type { DiagnosticDraft } from "@/lib/types";

export function PublicBreakdownSummary({ initial }: { initial: DiagnosticDraft }) {
  const router = useRouter();
  const [draft,setDraft] = useState(initial);
  const [website,setWebsite] = useState("");
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [shopVisited,setShopVisited] = useState(false);
  function choose(choice: "intervention" | "callback") {
    setError(""); setDraft(current => ({ ...current, choice, paymentPlan: "" }));
    window.setTimeout(() => document.getElementById("guest-contact")?.scrollIntoView({ block:"start", behavior:"smooth" }), 0);
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault(); if(busy) return; setError("");
    try {
      const payload = validateGuestDeclaration(draft);
      const id = draft.draftId || crypto.randomUUID();
      const saved = { ...draft, draftId:id };
      writeDraft(saved,"/resume"); setDraft(saved); setBusy(true);
      const session = await fetch("/api/public/declarations/session", { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({id}) });
      if(!session.ok) throw new Error((await session.json()).error || "L’envoi est momentanément indisponible.");
      const response = await fetch("/api/public/declarations", { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({draft:payload,website}) });
      const result = await response.json();
      if(!response.ok) throw new Error(result.error || "L’envoi a échoué. Réessayez.");
      writeDraft({ ...saved,diagnosticId:result.diagnosticId,guestSubmission:true });
      router.replace(`/demande-envoyee?id=${encodeURIComponent(result.diagnosticId)}`);
    } catch(cause) {setError(cause instanceof Error ? cause.message : "Connexion interrompue. Votre saisie est conservée.");setBusy(false);}
  }
  if(draft.diagnosticId) return <AppShell compact declarationFlow><p role="status">Ouverture de votre confirmation…</p></AppShell>;
  return <AppShell compact declarationFlow>
    <StepHeader eyebrow="Étape 4" title="Que souhaitez-vous faire ?" description="Votre panne est décrite. Choisissez la suite, sans créer de compte et sans validation par e-mail." />
    <DraftSave draft={draft} step="/resume" sync={false} />
    <BackLink href="/upload" label="Retour aux photos" />
    <DiagnosticSummary draft={draft} hideContact />
    <div className="spa-action-list mt-5">
      <SpaActionCard title="Trouver un technicien près de chez moi" description="Transmettre ma demande à SANISPA pour préparer une intervention." illustration="repair" selected={draft.choice==="intervention"} onClick={()=>choose("intervention")} />
      <SpaActionCard title="Demander à être rappelé" description="Échanger au téléphone avec SANISPA au sujet de ma panne." illustration="assistant" selected={draft.choice==="callback"} onClick={()=>choose("callback")} />
      <SpaActionCard title="Voir la boutique de pièces détachées" description="Consulter les pièces disponibles, sans renseigner mes coordonnées." illustration="filter" href={spaPartsShopLink.href} external onClick={()=>setShopVisited(true)} />
    </div>
    {draft.choice==="intervention" || draft.choice==="callback" ? <form id="guest-contact" onSubmit={submit} className="mt-6 scroll-mt-5 space-y-5 border border-sanispa-line bg-white p-5 sm:p-7">
      <h2 className="text-2xl font-semibold">{draft.choice==="callback" ? "Où pouvons-nous vous rappeler ?" : "Comment pouvons-nous vous contacter ?"}</h2>
      <p>Vos coordonnées servent à traiter cette demande. Aucun compte n’est créé.</p>
      <div className="grid gap-4 sm:grid-cols-2">
        {([['name','Votre nom','text','name'],['phone','Votre téléphone','tel','tel'],['postalCode','Code postal','text','postal-code'],['city','Ville','text','address-level2'],['email','E-mail (facultatif)','email','email']] as const).map(([field,label,type,autoComplete]) => <Field key={field} name={field} label={label} type={type} autoComplete={autoComplete} required={field!=="email"} value={draft[field]} onChange={value=>setDraft(current=>({...current,[field]:value}))} />)}
      </div>
      <div hidden aria-hidden="true"><label>Site internet<input name="website" tabIndex={-1} autoComplete="off" value={website} onChange={e=>setWebsite(e.target.value)} /></label></div>
      {draft.choice==="intervention" && draft.problemType!=="fuite" ? <DiagnosticQuestion question={spaAccessQuestion} value={draft.answers[spaAccessQuestion.id]} onChange={value=>setDraft(current=>updateDiagnosticAnswer(current,spaAccessQuestion.id,value))} /> : null}
      {error ? <p role="alert" className="font-semibold text-red-700">{error}</p> : null}
      <Button type="submit" disabled={busy} className="w-full sm:w-auto">{busy ? "Envoi en cours…" : draft.choice==="callback" ? "Envoyer ma demande de rappel" : "Envoyer ma demande de technicien"}</Button>
    </form> : null}
    {shopVisited ? <OptionalSpaAccount /> : null}
  </AppShell>;
}

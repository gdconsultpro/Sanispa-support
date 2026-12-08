"use client";
import { useEffect,useState } from "react";
import { AppShell } from "@/components/AppShell";
import { ButtonLink } from "@/components/Button";
import { OptionalSpaAccount } from "@/components/OptionalSpaAccount";
import { clearDraft,readDraft } from "@/lib/storage";
type Receipt={diagnosticId:string;reference:string;choice:string};
export default function GuestConfirmation() {
  const [receipt,setReceipt]=useState<Receipt|null>(null);
  const [error,setError]=useState("");
  useEffect(()=>{
    const controller=new AbortController();
    const id=new URLSearchParams(window.location.search).get("id");
    if(!id) {setError("La référence de votre confirmation est absente.");return;}
    void fetch(`/api/public/declarations?id=${encodeURIComponent(id)}`,{cache:"no-store",signal:controller.signal}).then(async response=>{
      const result=await response.json();if(!response.ok)throw new Error(result.error||"Confirmation indisponible.");
      if(controller.signal.aborted)return;
      setReceipt(result);if(readDraft().diagnosticId===id)clearDraft();
    }).catch(cause=>{if(!controller.signal.aborted)setError(cause instanceof Error?cause.message:"Connexion interrompue.");});
    return ()=>controller.abort();
  },[]);
  return <AppShell compact declarationFlow>
    <section className="border border-sanispa-line bg-white p-6 sm:p-8">
      <h1 className="text-3xl font-semibold">{receipt?"Votre demande est bien envoyée":"Confirmation de votre demande"}</h1>
      {receipt?<><p className="mt-5 text-2xl font-semibold">Dossier n°{receipt.reference}</p>
        <p className="mt-4">{receipt.choice==="callback"?"SANISPA a reçu votre demande de rappel et pourra vous contacter au numéro indiqué.":"SANISPA a reçu votre demande et va examiner les éléments pour préparer votre mise en relation avec un technicien."}</p>
        <p className="mt-3">Vous n’avez rien à valider par e-mail. Aucun compte ni abonnement n’a été créé.</p>
      </>:error?<p role="alert" className="mt-4">{error} Si vous avez déjà vu la confirmation d’envoi, évitez de refaire une demande et communiquez votre référence à SANISPA.</p>:<p role="status" className="mt-4">Vérification de la confirmation…</p>}
      <div className="mt-5"><ButtonLink href="/" variant="secondary">Revenir à l’accueil</ButtonLink></div>
      {receipt?<OptionalSpaAccount />:null}
    </section>
  </AppShell>;
}

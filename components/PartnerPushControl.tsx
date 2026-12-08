"use client";
import { useEffect,useState } from "react";
import { plannerRequest } from "@/lib/partner-planner-browser";
import { partnerAuthError } from "@/lib/partner-browser";
export function PartnerPushControl(){
  const [capability,setCapability]=useState<"checking"|"ready"|"install"|"unsupported">("checking");
  const [publicKey,setPublicKey]=useState<string|null>(null),[enabled,setEnabled]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
  useEffect(()=>{
    const ios=/iPad|iPhone|iPod/.test(navigator.userAgent) || navigator.platform==="MacIntel" && navigator.maxTouchPoints>1;
    if(ios && !window.matchMedia("(display-mode: standalone)").matches && !(navigator as Navigator&{standalone?:boolean}).standalone){setCapability("install");return;}
    if(!("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)){setCapability("unsupported");return;}
    let active=true;
    setCapability("ready");
    void Promise.all([plannerRequest("/api/partner/push"),navigator.serviceWorker.getRegistration("/").then(registration=>registration?.pushManager.getSubscription())])
      .then(async([config,subscription])=>{
        const status=subscription && config?.available ? await plannerRequest("/api/partner/push",{payload:{action:"status",endpoint:subscription.endpoint}}) : null;
        if(active){setPublicKey(config?.publicKey||null);setEnabled(status?.enabled===true);}
      })
      .catch(()=>{if(active)setMessage("Les notifications sont momentanément indisponibles. Réessayez en rouvrant cette page.");});
    return()=>{active=false;};
  },[]);
  async function enable(){
    setBusy(true);setMessage("");
    try{
      const permission=await Notification.requestPermission();
      if(permission!=="granted"){setMessage("Les notifications sont refusées. Vous pouvez les autoriser dans les réglages de votre téléphone.");return;}
      const registration=await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const encoded=publicKey!.replace(/-/g,"+").replace(/_/g,"/");
      const key=Uint8Array.from(atob(encoded),character=>character.charCodeAt(0));
      const subscription=await registration.pushManager.getSubscription() || await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
      const result=await plannerRequest("/api/partner/push",{payload:subscription.toJSON()});
      if(!result)return;
      setEnabled(true);setMessage(result.testSent?"Notifications activées. Une notification d’essai vient d’être envoyée : vérifiez sa réception sur votre téléphone.":"Notifications activées. L’envoi d’essai n’a pas pu être confirmé ; réessayez l’activation pour le vérifier.");
    }catch(cause){setMessage(partnerAuthError(cause));}finally{setBusy(false);}
  }
  async function disable(){
    setBusy(true);setMessage("");
    try{
      const registration=await navigator.serviceWorker.getRegistration("/");const subscription=await registration?.pushManager.getSubscription();
      if(subscription){await plannerRequest("/api/partner/push",{method:"DELETE",payload:{endpoint:subscription.endpoint}});await subscription.unsubscribe();}
      setEnabled(false);setMessage("Notifications désactivées sur ce téléphone.");
    }catch(cause){setMessage(partnerAuthError(cause));}finally{setBusy(false);}
  }
  return <section className="my-4 rounded-xl border border-sanispa-line bg-white p-4" aria-label="Notifications du technicien">
    <h2 className="font-bold">Notifications sur mon téléphone</h2>
    <p className="mt-1 text-sm">Recevez une alerte lorsqu’une intervention vous est affectée, déplacée ou retirée. Touchez l’alerte pour ouvrir votre planning ou le dossier.</p>
    {capability==="install"?<p className="mt-2 text-sm font-bold">Sur iPhone : ouvrez cette page dans Safari, touchez Partager puis « Sur l’écran d’accueil ». Ouvrez ensuite SANISPA depuis son icône pour activer les notifications.</p>
      :capability==="unsupported"?<p className="mt-2 text-sm">Ce navigateur ne permet pas les notifications. Ouvrez l’application sur un iPhone ou un téléphone Android compatible.</p>
      :capability==="ready"?<button type="button" className="focus-ring mt-3 min-h-11 rounded-lg border px-4 py-2 font-bold" disabled={busy || !publicKey} onClick={()=>void(enabled?disable():enable())}>{busy?"En cours…":enabled?"Désactiver sur ce téléphone":publicKey?"Activer les notifications":"Activation indisponible pour le moment"}</button>:null}
    {capability==="ready" && enabled ? <button type="button" className="focus-ring ml-3 mt-3 min-h-11 font-bold underline" disabled={busy || !publicKey} onClick={()=>void enable()}>Envoyer une notification d’essai</button>:null}
    {message?<p role="status" className="mt-3 text-sm">{message}</p>:null}
    <details className="mt-3 text-sm"><summary className="cursor-pointer font-bold">Installer Sanispa Support sur mon téléphone</summary><p className="mt-2">iPhone : Safari → Partager → Sur l’écran d’accueil. Android : menu de Chrome → Installer l’application ou Ajouter à l’écran d’accueil.</p></details>
  </section>;
}

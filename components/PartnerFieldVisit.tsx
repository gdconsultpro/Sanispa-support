"use client";
import { PartnerReportReview } from "./PartnerReportReview";
import { readPhotoDraft, writePhotoDraft } from "@/lib/partner-photo-draft";

import { PartnerCaseFollowup } from "./PartnerCaseFollowup";

import { PartnerFieldStock } from "@/components/PartnerFieldStock";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Camera, ClipboardCheck, Download, Mail, MapPin, Phone, Play } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button, ButtonLink } from "@/components/Button";
import { CustomerSignaturePad } from "@/components/CustomerSignaturePad";
import { partnerEquipmentEndpoint, PartnerSpaOptions } from "@/components/PartnerClientSpas";
import { PartnerVisitDelete } from "@/components/PartnerVisitDelete";
import { PartnerVisitUnplan } from "@/components/PartnerVisitUnplan";
import { localDateTime } from "@/lib/client-browser-api";
import { compressPhoto } from "@/lib/compress-photo";
import { downloadBlob } from "@/lib/download";
import { partnerAuthError } from "@/lib/partner-browser";
import { fieldReportFilename, type FieldReport, type FieldSource, type FieldVisit } from "@/lib/partner-field";
import type { SignatureStrokes } from "@/lib/partner-field-signature";
import { emptyFieldNextSteps, fieldChoices, fieldForms, fieldPhotoLabels, fieldReportRows, requiredFieldPhotos,
  type FieldPhotoKind } from "@/lib/partner-field-forms";
import { partnerClientPath, partnerDirections, partnerEditVisitPath, partnerPrivateVisitPath, partnerSpaOption, plannerDate } from "@/lib/partner-planner";
import { PlannerRequestError, plannerDownload, plannerRequest } from "@/lib/partner-planner-browser";
import { appointmentUnplanLabel } from "@/lib/partner-unplanning";
import { workStatusLabels, workspacePath } from "@/lib/partner-workspace";

const card = "min-w-0 rounded-2xl border border-sanispa-line bg-white p-4 sm:p-5";
const input = "focus-ring mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-sanispa-line bg-white p-2.5 text-base font-normal";
const link = "focus-ring inline-flex min-h-11 items-center text-sm font-bold text-sanispa-blue underline";
const dateLabel = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" });
type Draft = { id: string; performed: string; findings: string; actions: string; nextSteps: string; onSite: boolean; fieldAnswers: Record<string, string> };
const emptyDraft: Draft = { id: "", performed: "", findings: "", actions: "", nextSteps: "", onSite: false, fieldAnswers: {} };

function draftOnDevice(key: string, reports: FieldVisit["reports"], start?: string) {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null") as Partial<Draft> | null;
    if (saved?.id && reports.some(report => report.id === saved.id)) localStorage.removeItem(key);
    else if (saved?.id && typeof saved.performed === "string" && typeof saved.findings === "string" &&
      typeof saved.actions === "string" && typeof saved.nextSteps === "string" && typeof saved.onSite === "boolean")
      return { id: saved.id, performed: saved.performed, findings: saved.findings, actions: saved.actions, nextSteps: saved.nextSteps, onSite: saved.onSite,
        fieldAnswers: saved.fieldAnswers && typeof saved.fieldAnswers === "object"
          ? Object.fromEntries(Object.entries(saved.fieldAnswers).filter(([, value]) => typeof value === "string")) : {},
      };
  } catch { /* The form still works when local storage is unavailable. */ }
  return { ...emptyDraft, performed: start ? localDateTime(new Date(start)) : "" };
}

export function PartnerFieldVisit({ id, source }: { id: string; source: FieldSource }) {
  const router = useRouter();
  const base = `/api/partner/field/${source}/${id}`;
  const [data, setData] = useState<FieldVisit | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [draftNote, setDraftNote] = useState("");
  const [spaId, setSpaId] = useState("");
  const [fieldBusy, setBusy] = useState(false);
  const [stockBusy, setStockBusy] = useState(false);
  const busy = fieldBusy || stockBusy;
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [formError, setFormError] = useState("");
  const [confirmValidation, setConfirmValidation] = useState(false);
  const [signatureStrokes, setSignatureStrokes] = useState<SignatureStrokes>([]);
  const [signer, setSigner] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [sendingReport, setSendingReport] = useState<string | null>(null);
  const [mailError, setMailError] = useState<{ id: string; message: string } | null>(null);
  const sending = useRef(false);
  const [pendingPhotos, setPendingPhotos] = useState<{ id: string; file: File; kind: FieldPhotoKind }[]>([]);
  const working = useRef(false);
  const draftKey = useRef("");

  const load = useCallback(async (signal?: AbortSignal) => {
    const result: (FieldVisit & { userId: string }) | null = await plannerRequest(base, { signal }).catch(cause => {
      if (!signal?.aborted && cause instanceof PlannerRequestError && [403, 404].includes(cause.status)) setData(null);
      throw cause;
    });
    if (!result || signal?.aborted) return;
    setData(result);
    if (signal) {
      setSpaId(result.spaId ?? "");
      draftKey.current = source === "sanispa" ? `sanispa-report-v1:${result.userId}:${id}` : `sanispa-field-private:${result.userId}:${id}`;
      const restored = draftOnDevice(draftKey.current, result.reports, result.session?.started_at);
      setDraft(restored);
      if (restored.id) setDraftNote("Brouillon retrouvé sur cet appareil.");
      const stored=await readPhotoDraft(draftKey.current).catch(()=>[]);
      if(!signal.aborted){setPendingPhotos(stored.filter(photo=>!result.photos.some(saved=>saved.id===photo.id)));}

    }
    return result;
  }, [base, id, source]);
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal).catch(cause => { if (!controller.signal.aborted) setError(partnerAuthError(cause)); });
    function checkAccess() {
      if (document.visibilityState !== "visible" || working.current) return;
      void load().catch(cause => { if (!controller.signal.aborted) setError(partnerAuthError(cause)); });
    }
    document.addEventListener("visibilitychange", checkAccess);
    return () => {
      controller.abort();
      document.removeEventListener("visibilitychange", checkAccess);
    };
  }, [load]);
  const available = Boolean(data);
  useEffect(() => {
    if (!available) return;
    const hash = window.location.hash.slice(1);
    if (["rapport", "rendez-vous", "photos", "pieces"].includes(hash)) document.getElementById(hash)?.scrollIntoView({ block: "start" });
  }, [available]);

  function editDraft(changes: Partial<Draft>) {
    setFormError("");
    const next = { ...draft, id: draft.id || crypto.randomUUID(), ...changes };
    setDraft(next);
    try {
      localStorage.setItem(draftKey.current, JSON.stringify(next));
      setDraftNote(navigator.onLine ? "Brouillon enregistré sur cet appareil." : "Hors connexion · brouillon conservé ici, envoi en attente.");
    } catch { setDraftNote("Gardez la page ouverte pour conserver cette saisie."); }
  }

  async function action(run: () => Promise<unknown>, message: string, after?: () => void) {
    if (working.current || stockBusy) return;
    working.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (!await run()) return;
      after?.();
      setNotice(message);
      const result = await load();
      if (result) {
        setSpaId(result.spaId ?? "");
        if (result.session && !result.session.submitted_at)
          setDraft(current => current.performed ? current : { ...current, performed: localDateTime(new Date(result.session!.started_at)) });
      }
    } catch (cause) {
      if (cause instanceof PlannerRequestError && [403, 404].includes(cause.status))
        await load().catch(() => null);
      setError(partnerAuthError(cause));
    }
    finally { working.current = false; setBusy(false); }
  }

  function photoUrl(session: string, photo: string, kind: FieldPhotoKind = "extra") {
    return base + "?" + new URLSearchParams({ session, photo, kind });
  }
  function rememberPhotos(photos: typeof pendingPhotos){
    setPendingPhotos(photos);
    void writePhotoDraft(draftKey.current,photos).then(()=>setDraftNote(photos.length?"Photos conservées sur cet appareil · envoi en attente.":"Brouillon enregistré sur cet appareil.")).catch(()=>setDraftNote("Stockage indisponible : gardez cette page ouverte pour conserver les photos."));
  }
  function uploadPhotos() {
    const session = data?.session;
    if (!session || !pendingPhotos.length) return;
    void action(async () => {
      const uploaded:string[]=[];
      for (const { id, file, kind } of pendingPhotos) {
        const encoded = await compressPhoto(file);
        const blob = await (await fetch(encoded)).blob();
        if (!await plannerRequest(photoUrl(session.id, id, kind), { photo: blob })) return null;
        const remaining=pendingPhotos.filter(photo => photo.id !== id && !uploaded.includes(photo.id));
        uploaded.push(id);
        rememberPhotos(remaining);
      }
      return true;
    }, "Photos enregistrées.");
  }

  function managePrivate(kind: "deleteVisit" | "unplanVisit") {
    return action(async () => {
      const result = await plannerRequest("/api/partner/planning", { payload: { action: kind, id, expected_at: data?.version } });
      if (result && kind === "deleteVisit") {
        window.location.assign("/partenaire/interventions");
        return null;
      }
      return result;
    }, "L’intervention est de nouveau à planifier.");
  }

  async function downloadReport(reportId: string) {
    setDownloading(reportId);
    setError("");
    try {
      const pdf = await plannerDownload(base + "?" + new URLSearchParams({ rapport: reportId }));
      if (pdf) downloadBlob(pdf, fieldReportFilename(reportId));
    } catch (cause) { setError(partnerAuthError(cause)); }
    finally { setDownloading(null); }
  }

  async function emailReport(reportId: string, expectedEmail: string) {
    if (sending.current) return;
    sending.current = true;
    setSendingReport(reportId);
    setMailError(null);
    try {
      const result = await plannerRequest(base, {
        payload: { action: "sendPdf", reportId, expectedEmail }, signal: AbortSignal.timeout(45000),
      });
      if (result?.sentAt) setData(current => current && {
        ...current, reports: current.reports.map(report => report.id === reportId ? { ...report, pdfSentAt: result.sentAt } : report),
      });
    } catch (cause) {
      setMailError({ id: reportId, message: partnerAuthError(cause) });
    } finally {
      sending.current = false;
      setSendingReport(null);
    }
  }

  function createFollowup(reportId: string) {
    void action(async () => {
      const result = await plannerRequest(base, { payload: { action: "followup", reportId } });
      if (!result?.visitId) return null;
      if (data?.canManage) {
        router.push(partnerPrivateVisitPath(result.visitId));
        return null;
      }
      return result;
    }, "La nouvelle intervention a été ajoutée à la liste À planifier.");
  }

  const session = data?.session;
  const spa = data?.spas.find(item => item.id === data.spaId);
  const template = data?.reportTemplate;
  const signerName = signer ?? data?.customer.name ?? "";
  const requiredPhotos = template ? requiredFieldPhotos[template] : [];
  const photoKinds: FieldPhotoKind[] = [...requiredPhotos, "extra", ...(template === "sav" ? ["receipt" as const] : [])];
  const fieldAnswers = {
    nature: "Réparation de panne", observations: draft.findings, works: draft.actions,
    spa: (spa ? [spa.brand, spa.model].filter(Boolean).join(" ") : data?.declaredSpa) || "",
    ...draft.fieldAnswers,
  } as Record<string, string>;
  function queuePhotos(files: FileList | null, kind: FieldPhotoKind) {
    const count = kind === "receipt" ? 1 : 12 - (data?.photos.length ?? 0) - pendingPhotos.length;
    const selected = Array.from(files ?? []).slice(0, Math.max(0, count));
    if (selected.length) {
      setFormError("");
      rememberPhotos([...pendingPhotos, ...selected.map(file => ({ id: crypto.randomUUID(), file, kind }))]);
    }
  }
  const [fieldTab, setFieldTab] = useState<"description" | "report" | "parts">("description");
  useEffect(() => {
    const followHash = () => { if (["#rapport", "#photos"].includes(window.location.hash)) setFieldTab("report"); };
    followHash(); window.addEventListener("hashchange", followHash);
    return () => window.removeEventListener("hashchange", followHash);
  }, []);
  const terrain = usePathname().startsWith("/terrain");
  const canManage = data?.canManage && !terrain;
  const draftOpen = Boolean(session && !session.submitted_at);
  const active = data && !["review", "validated", "closed", "followup"].includes(data.workStatus);
  const phone = data?.customer.phone?.replace(/[^+\d]/g, "");
  return <div className="field-visit mt-4 grid gap-4">
    {error ? <div className="rounded-xl bg-red-50 p-3 text-red-800">
      <p role="alert">{error}</p>
      <button type="button" className={link} disabled={busy} onClick={() => {
        setError("");
        void load(new AbortController().signal).catch(cause => setError(partnerAuthError(cause)));
      }}>Actualiser la fiche</button>
    </div> : null}
    {notice ? <p role="status" className="rounded-xl bg-emerald-50 p-3 font-semibold text-emerald-900">{notice}</p> : null}
    {!data && !error ? <p role="status">Chargement de la fiche terrain…</p> : null}
    {data ? <>
      <div className="field-tabs" role="tablist" aria-label="Fiche d’intervention">
        {([ ["description", "Description"], ["report", "Rapport"], ["parts", "Pièces"] ] as const).map(([key,label]) => <button key={key} type="button" role="tab" id={"field-tab-"+key} aria-selected={fieldTab===key} aria-controls={"field-panel-"+key} tabIndex={fieldTab===key?0:-1} onClick={() => setFieldTab(key)} onKeyDown={event => {
          const keys=["description","report","parts"] as const; const index=keys.indexOf(key);
          const next=event.key==="ArrowRight"?keys[(index+1)%3]:event.key==="ArrowLeft"?keys[(index+2)%3]:event.key==="Home"?keys[0]:event.key==="End"?keys[2]:null;
          if(next){event.preventDefault();setFieldTab(next);document.getElementById("field-tab-"+next)?.focus();}
        }}>{label}</button>)}
      </div>
      <div className="field-tab-panel" role="tabpanel" id="field-panel-description" aria-labelledby="field-tab-description" hidden={fieldTab!=="description"}>
      <section className={card} id="rendez-vous" aria-labelledby="field-customer">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 id="field-customer" className="break-words text-xl font-bold">{data.customer.name}</h2>
            <p className="break-words text-sm">{data.title}{data.reference ? " · " + data.reference : ""}</p>
          </div>
          <span className="rounded-lg bg-sanispa-ice px-2.5 py-1 text-sm font-bold">{workStatusLabels[data.workStatus]}</span>
        </div>
        {data.customer.address ? <p className="mt-2 break-words">{data.customer.address}</p> : null}
        <div className="mt-3 flex flex-wrap gap-2">
          {phone ? <a aria-label="Appeler le client" href={"tel:" + phone} className="focus-ring inline-flex min-h-12 items-center gap-2 rounded-xl bg-sanispa-blue px-4 font-bold text-white">
            <Phone aria-hidden="true" size={18} /> Appeler
          </a> : null}
          {data.customer.address ? <a href={partnerDirections(data.customer.address)} target="_blank" rel="noreferrer" className="focus-ring inline-flex min-h-12 items-center gap-2 rounded-xl border border-sanispa-line px-4 font-bold">
            <MapPin aria-hidden="true" size={18} /> Itinéraire
          </a> : null}
        </div>
        {data.appointment ? <p className="mt-3 text-sm font-semibold">{dateLabel.formatRange(new Date(data.appointment.starts_at), new Date(data.appointment.ends_at))}</p>
          : <p className="mt-3 text-sm">Rendez-vous à planifier.</p>}
        {session ? <p className="mt-1 text-sm">Démarrée le {dateLabel.format(new Date(session.started_at))}</p> : null}
        {data.description ? <p className="mt-3 whitespace-pre-wrap break-words rounded-lg bg-sanispa-ice p-3 text-sm">{data.description}</p> : null}
      </section>

      <details className="border border-sanispa-line bg-white p-4"><summary className="focus-ring min-h-11 cursor-pointer font-bold">Suivi du dossier et pièces à prévoir</summary><PartnerCaseFollowup source={source} id={id} /></details>

      {data.previousReport ? <section className={card} aria-labelledby="previous-report">
        <h2 id="previous-report" className="text-lg font-bold">Compte rendu précédent</h2>
        <FieldReportDetails report={data.previousReport} />
        <Link className={link} href={(data.previousReport.source === "private"
          ? partnerPrivateVisitPath(data.previousReport.visitId)
          : "/partenaire/interventions/" + data.previousReport.visitId) + "#rapport"}>Voir l’intervention précédente</Link>
        {canManage && !data.appointment ? <div className="mt-2"><ButtonLink href={partnerEditVisitPath(id)}>Planifier le rendez-vous</ButtonLink></div> : null}
      </section> : null}

      <section className={card} aria-labelledby="field-spa">
        <h2 id="field-spa" className="text-lg font-bold">Spa concerné</h2>
        <p className="mt-1 break-words">{spa ? partnerSpaOption(spa) : data.declaredSpa || "Spa à renseigner"}</p>
        {data.canEditSpa && data.spas.length ? <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={event => {
          event.preventDefault();
          void action(() => source === "private"
            ? plannerRequest(base, { payload: { action: "spa", spaId: spaId || null, version: data.version } })
            : plannerRequest(partnerEquipmentEndpoint, { payload: { action: "linkDossierSpa", client_id: data.customer.clientId, diagnostic_id: id, spa_id: spaId || null } }),
          "Spa rattaché à l’intervention.");
        }}>
          <label className="min-w-0 flex-1 text-sm font-bold">Spa dans le carnet
            <select value={spaId} onChange={event => setSpaId(event.target.value)} className={input} disabled={busy}><PartnerSpaOptions spas={data.spas} /></select>
          </label>
          <Button type="submit" variant="secondary" disabled={busy || spaId === (data.spaId ?? "")}>Enregistrer le spa</Button>
        </form> : null}
        {canManage && data.customer.clientId ? <Link href={partnerClientPath(data.customer.clientId)} className={link}>Fiche client et équipements</Link> : null}
      </section>

      {data.unplannedAppointments?.length ? <section className={card}>
        <h2 className="text-lg font-bold">Historique des créneaux</h2>
        <ul className="mt-2 space-y-2 text-sm">{data.unplannedAppointments.map(change => <li key={change.unplanned_at}>
          <p className="font-bold">{change.starts_at && change.ends_at ? dateLabel.formatRange(new Date(change.starts_at), new Date(change.ends_at)) : "Remise à disposition avant planification"}</p>
          <p className="break-words">{appointmentUnplanLabel(change)}</p>
        </li>)}</ul>
      </section> : null}

      </div>
      <div className="field-tab-panel" role="tabpanel" id="field-panel-parts" aria-labelledby="field-tab-parts" hidden={fieldTab!=="parts"}>
        {session ? <PartnerFieldStock key={session.id} endpoint={base} session={session.id} editable={Boolean(draftOpen && active)} busy={busy} onSaving={setStockBusy} /> : <section className={card}><h2 className="text-lg font-bold">Pièces utilisées</h2><p className="mt-2">Démarrez l’intervention pour ajouter les pièces utilisées sur place.</p></section>}
      </div>
      <div className="field-tab-panel" role="tabpanel" id="field-panel-report" aria-labelledby="field-tab-report" hidden={fieldTab!=="report"}>
      {!session && !data.reports.length ? <section className={card}><h2 className="text-lg font-bold">{template ? fieldForms[template].title : "Compte rendu"}</h2><p className="mt-2">Démarrez l’intervention pour remplir le rapport et ajouter vos photos.</p></section> : null}
      {draftOpen || data.photos.length ? <section className={card} id="photos" aria-labelledby="field-photos">
        <h2 id="field-photos" className="text-lg font-bold">Photos d’intervention</h2>
        {draftOpen ? <>
          <p className="mt-1 text-sm">{source === "sanispa" ? "Les photos seront accessibles au client avec le compte rendu." : "Les photos sont visibles dans votre entreprise."}</p>
          <div className="my-3 grid gap-2 sm:grid-cols-2">
            {photoKinds.map(kind => {
              const saved = data.photos.filter(photo => photo.kind === kind).length;
              const queued = pendingPhotos.filter(photo => photo.kind === kind).length;
              const disabled = busy || data.photos.length + pendingPhotos.length >= 12 || (kind === "receipt" && saved + queued > 0);
              return <fieldset key={kind} className="min-w-0 rounded-lg border border-sanispa-line p-2.5" disabled={disabled}>
                <legend className="px-1 text-sm font-bold">{fieldPhotoLabels[kind]} {requiredPhotos.includes(kind) ? "*" : "(facultatif)"}</legend>
                {kind === "receipt" ? <p className="mb-1 text-xs text-sanispa-steel">Visible dans votre espace partenaire.</p> : null}
                {saved || queued ? <p className="mb-1 text-xs">{saved} enregistrée{saved > 1 ? "s" : ""}{queued ? ` · ${queued} à enregistrer` : ""}</p> : null}
                <div className="flex flex-wrap gap-2">
                  <label className="focus-within:ring-2 inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-sanispa-line px-2.5 text-sm font-bold">
                    <Camera aria-hidden="true" size={17} /> Prendre une photo
                    <input type="file" aria-label={"Prendre une photo · " + fieldPhotoLabels[kind]} accept="image/jpeg,image/png,image/webp"
                      capture="environment" className="sr-only" onChange={event => {
                        queuePhotos(event.target.files, kind);
                        event.target.value = "";
                      }} />
                  </label>
                  <label className="focus-within:ring-2 inline-flex min-h-11 cursor-pointer items-center rounded-lg border border-sanispa-line px-2.5 text-sm font-bold">
                    Choisir des photos
                    <input type="file" aria-label={"Choisir des photos · " + fieldPhotoLabels[kind]} accept="image/jpeg,image/png,image/webp"
                      multiple={kind !== "receipt"} className="sr-only" onChange={event => {
                        queuePhotos(event.target.files, kind);
                        event.target.value = "";
                      }} />
                  </label>
                </div>
              </fieldset>;
            })}
          </div>
          {pendingPhotos.length ? <div>
            <ul className="text-sm">{pendingPhotos.map(({ id, file, kind }) => <li key={id} className="flex items-center gap-3 break-all">
              {fieldPhotoLabels[kind]} · {file.name}<button type="button" className={link} disabled={busy} onClick={() => rememberPhotos(pendingPhotos.filter(photo => photo.id !== id))}>Retirer de la sélection</button>
            </li>)}</ul>
            <Button type="button" variant="secondary" onClick={uploadPhotos} disabled={busy}>Enregistrer les photos sélectionnées</Button>
          </div> : null}
        </> : null}
        {canManage && data.photos.length ? <Button type="button" variant="secondary" disabled={downloading!==null} onClick={async()=>{setDownloading("photos");try{const blob=await plannerDownload(base+"?photos=zip");if(blob)downloadBlob(blob,"photos-intervention.zip");}catch(cause){setError(partnerAuthError(cause));}finally{setDownloading(null);}}}>Télécharger toutes les photos (ZIP)</Button> : null}
        {data.photos.length ? <ul className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">{data.photos.map((photo, index) => <li key={photo.id}>
          <FieldPhotoPreview url={photo.url} label={`Photo d’intervention ${index + 1}`} />
          {canManage ? <button type="button" className={link} onClick={()=>void plannerDownload(photo.url).then(blob=>{if(blob)downloadBlob(blob,photo.kind+"-"+photo.id+".jpg");}).catch(cause=>setError(partnerAuthError(cause)))}>Télécharger la photo {index+1}</button> : null}
          <p className="mt-1 text-xs font-semibold">{fieldPhotoLabels[photo.kind]}</p>
          {draftOpen && session ? <button type="button" className={link} disabled={busy} onClick={() =>
            void action(() => plannerRequest(photoUrl(session.id, photo.id), { method: "DELETE" }), "Photo retirée.")}>Retirer la photo {index + 1}</button> : null}
        </li>)}</ul> : null}
      </section> : null}

      <section className={card} id="rapport" aria-labelledby="field-report">
        <h2 id="field-report" className="text-lg font-bold">Compte rendu</h2>
        {draftOpen && session ? <form className="mt-3" onSubmit={event => {
          event.preventDefault();
          if (pendingPhotos.length) { setFormError("Enregistrez ou retirez les photos sélectionnées avant de valider."); return; }
          const missing = requiredPhotos.filter(kind => !data.photos.some(photo => photo.kind === kind));
          if (missing.length) { setFormError("Ajoutez les photos obligatoires avant de valider."); return; }
          const performed = new Date(draft.performed);
          if (!draft.id || !Number.isFinite(+performed) || !draft.onSite) return;
          void action(() => plannerRequest(base, { payload: {
            action: "report", session: session.id, id: draft.id, performedAt: performed.toISOString(),
            findings: draft.findings, actions: draft.actions, nextSteps: draft.nextSteps, onSite: draft.onSite,
            ...(template ? { details: fieldAnswers } : {}),
            ...(template && signatureStrokes.length ? { signature: { name: signerName.trim(), strokes: signatureStrokes } } : {}),
          } }), source === "sanispa" ? "Compte rendu validé et transmis au client." : "Compte rendu validé. Intervention terminée.", () => {
            try { localStorage.removeItem(draftKey.current); } catch { /* Cleared on the next load. */ }
            setDraft(emptyDraft);
            setDraftNote("");
            setSignatureStrokes([]);
            setSigner(null);
          });
        }}>
          {draftNote ? <p role="status" className="mb-2 text-sm font-semibold text-sanispa-steel">{draftNote}</p> : null}
          <fieldset disabled={busy} className="grid min-w-0 gap-3">
            {template ? <h3 className="text-lg font-bold">{fieldForms[template].title}</h3> : null}
            <label className="min-w-0 text-sm font-bold">Date et heure de l’intervention
              <input className={input} type="datetime-local" required value={draft.performed} onChange={event => editDraft({ performed: event.target.value })} />
            </label>
            {template ? fieldForms[template].fields.map(field => {
              const change = (value: string) => editDraft({ fieldAnswers: { ...draft.fieldAnswers, [field.key]: value } });
              return <label key={field.key} className="min-w-0 text-sm font-bold">
                {field.label}{field.optional ? " (facultatif)" : " *"}
                {field.type === "choice" ? <select required value={fieldAnswers[field.key] ?? ""} className={input} onChange={event => change(event.target.value)}>
                  <option value="">Choisir</option>
                  {(field.options ?? fieldChoices).map(option => <option key={option} value={option}>{option}</option>)}
                </select> : field.type === "area" ? <textarea className={input} rows={3} required={!field.optional} maxLength={5000}
                  value={fieldAnswers[field.key] ?? ""} onChange={event => change(event.target.value)} />
                  : <input className={input} required maxLength={180} value={fieldAnswers[field.key] ?? ""} onChange={event => change(event.target.value)} />}
              </label>;
            }) : ([
              ["findings", "Constat sur place", 20, 5000], ["actions", "Travaux et contrôles effectués", 20, 5000],
              ["nextSteps", "Suite à donner", 5, 3000],
            ] as const).map(([key, label, min, max]) => <label key={key} className="text-sm font-bold">{label}
              <textarea className={input} rows={3} minLength={min} maxLength={max} required value={draft[key]} onChange={event => editDraft({ [key]: event.target.value })} />
            </label>)}
            {template ? <label className="text-sm font-bold">Suite à donner{template === "sav" && fieldAnswers.finished === "Non" ? " *" : " (facultatif)"}
              <textarea className={input} rows={2} minLength={5} maxLength={3000} required={template === "sav" && fieldAnswers.finished === "Non"}
                value={draft.nextSteps} onChange={event => editDraft({ nextSteps: event.target.value })} />
            </label> : null}
            <label className="flex items-start gap-2 py-2 text-sm"><input type="checkbox" required checked={draft.onSite}
              onChange={event => editDraft({ onSite: event.target.checked })} className="mt-0.5 h-5 w-5" /> Je confirme avoir réalisé l’intervention sur place.</label>
            {template ? <fieldset className="min-w-0 rounded-lg border border-sanispa-line bg-sanispa-ice p-3">
              <legend className="px-1 text-sm font-bold">Signature du client (facultative)</legend>
              <label className="mb-2 block text-sm font-bold">Nom du signataire
                <input type="text" value={signerName} onChange={event => setSigner(event.target.value)} maxLength={140}
                  required={signatureStrokes.length > 0} className={input} />
              </label>
              <CustomerSignaturePad strokes={signatureStrokes} onChange={setSignatureStrokes} disabled={busy} />
            </fieldset> : null}
            {formError ? <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-800">{formError} <a href="#photos" className="font-bold underline">Voir les photos</a></p> : null}
            <Button type="submit"><ClipboardCheck aria-hidden="true" size={18} /> {source === "sanispa" ? "Valider et transmettre au client" : "Valider le compte rendu"}</Button>
          </fieldset>
        </form> : null}
        {data.reports.map(report => <article key={report.id} className="mt-3 rounded-xl border border-sanispa-line p-3">
          <FieldReportDetails report={report} />
          {canManage ? <PartnerReportReview base={base} report={report}/> : null}
          {report.customerSigner ? <p className="mt-3 text-sm font-bold">Signé sur place par {report.customerSigner}</p> : null}
          {source === "sanispa" ? <p className="mt-3 text-sm font-bold">{report.client_validated_at ? "Validé par le client" : "En attente de validation par le client"}</p> : null}
          {source === "private" && data.workStatus === "validated" ? <p className="mt-3 text-sm font-bold">Compte rendu validé</p> : null}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" variant="secondary" disabled={downloading !== null} onClick={() => void downloadReport(report.id)}>
              <Download aria-hidden="true" size={18} /> {downloading === report.id ? "Préparation du PDF…" : "Télécharger le PDF"}
            </Button>
            <Button type="button" variant="secondary" disabled={busy} onClick={() => createFollowup(report.id)}>Prévoir une nouvelle intervention</Button>
          </div>
          {report.customerSigner && (source === "sanispa" || data.workStatus === "validated") ? <div className="mt-3">
            {data.reportRecipient ? <>
              {report.pdfSentAt ? <p role="status" className="break-all text-sm font-semibold text-emerald-800">
                PDF envoyé à {data.reportRecipient} le {dateLabel.format(new Date(report.pdfSentAt))}
              </p> : <>
                <p className="mb-2 break-all text-sm">Destinataire de l’e-mail · {data.reportRecipient}</p>
                <Button type="button" disabled={sendingReport !== null} onClick={() => void emailReport(report.id, data.reportRecipient!)}>
                  <Mail size={18} aria-hidden="true" /> {sendingReport === report.id ? "Envoi en cours…" : "Envoyer le PDF au client"}
                </Button>
              </>}
            </> : <p className="text-sm">Renseignez une adresse e-mail valide pour envoyer le PDF.
              {canManage && source === "private" && data.customer.clientId ? <> <Link href={partnerClientPath(data.customer.clientId)}
                className="font-bold underline">Ouvrir la fiche client</Link></> : null}
            </p>}
            {mailError?.id === report.id ? <p role="alert" className="mt-2 text-sm text-red-800">{mailError.message}</p> : null}
          </div> : null}
        </article>)}
        {!draftOpen && !data.reports.length ? <p className="mt-2 text-sm">{data.workStatus === "review" || data.workStatus === "validated"
          ? "Cette intervention a été enregistrée sans compte rendu terrain." : "Démarrez l’intervention pour rédiger son compte rendu."}</p> : null}
        {data.canValidate ? <div className="mt-3 flex flex-wrap items-center gap-2">
          {confirmValidation ? <>
            <Button type="button" disabled={busy} onClick={() => void action(() => plannerRequest(base, {
              payload: { action: "validate", version: data.version },
            }), "Compte rendu validé.", () => setConfirmValidation(false))}>Confirmer la validation</Button>
            <Button type="button" variant="secondary" disabled={busy} onClick={() => setConfirmValidation(false)}>Annuler</Button>
          </> : <Button type="button" disabled={busy} onClick={() => setConfirmValidation(true)}>{data.reports.length ? "Valider le compte rendu" : "Valider l’intervention"}</Button>}
        </div> : null}
      </section>

      {canManage ? (source === "sanispa" ? <Link className={link} href={`/partenaire/interventions/${id}/gestion#rendez-vous`}>Gestion du dossier SANISPA</Link> : <details className={card}>
        <summary className="cursor-pointer font-bold">Gestion de l’intervention</summary>
        <div className="mt-2 flex flex-wrap items-start gap-3">
          {active && !session ? <ButtonLink variant="secondary" href={partnerEditVisitPath(id)}>{data.appointment ? "Modifier le rendez-vous" : "Planifier le rendez-vous"}</ButtonLink> : null}
          <Link className={link} href={workspacePath("map", {
            ...(data.appointment ? { day: plannerDate(new Date(data.appointment.starts_at)), period: "day" } : {}), status: data.workStatus,
          }, "private:" + id)}>Retrouver sur la carte</Link>
          {active && !session ? <PartnerVisitDelete disabled={busy} onDelete={() => managePrivate("deleteVisit")} /> : null}
          {active && !session && data.appointment && Date.parse(data.appointment.starts_at) > Date.now() ?
            <PartnerVisitUnplan disabled={busy} onUnplan={() => managePrivate("unplanVisit")} /> : null}
        </div>
      </details>) : null}
      </div>
      {active && data.canStart && !session ? <div className="field-start-bar"><Button type="button" disabled={busy} onClick={() => {
        void action(() => plannerRequest(base, { payload: { action: "start" } }), "Intervention démarrée.", () => setFieldTab("report"));
      }}><Play aria-hidden="true" size={20} /> Démarrer l’intervention</Button><p>Avant ou après l’heure prévue · Heure réelle enregistrée</p></div> : null}
    </> : null}
  </div>;
}

function FieldPhotoPreview({ url, label }: { url: string; label: string }) {
  const [image, setImage] = useState("");
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    let objectUrl = "";
    void plannerDownload(url, controller.signal).then(blob => {
      if (!blob || controller.signal.aborted) return;
      objectUrl = URL.createObjectURL(blob);
      setImage(objectUrl);
    }).catch(() => {
      if (!controller.signal.aborted) setUnavailable(true);
    });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [url]);

  if (!image) return <p className="aspect-square rounded-lg bg-sanispa-ice p-2 text-sm">{unavailable ? "Photo indisponible" : "Chargement de la photo…"}</p>;
  return <a className="focus-ring block" href={image} target="_blank" rel="noreferrer">
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={image} className="aspect-square w-full rounded-lg object-cover" alt={label} />
  </a>;
}

function FieldReportDetails({ report }: { report: Pick<FieldReport, "performed_at" | "findings" | "actions" | "next_steps" | "details"> }) {
  return <>
    <p className="mt-1 text-sm font-semibold">{dateLabel.format(new Date(report.performed_at))}</p>
    {report.details ? <dl className="mt-2 space-y-2 text-sm">
      {fieldReportRows(report.details).map(row => <div key={row.label}>
        <dt className="font-bold">{row.label}</dt><dd className="whitespace-pre-wrap break-words">{row.value}</dd>
      </div>)}
      {report.next_steps !== emptyFieldNextSteps ? <div><dt className="font-bold">Suite à donner</dt><dd className="whitespace-pre-wrap break-words">{report.next_steps}</dd></div> : null}
    </dl> : <dl className="mt-2 grid gap-1 text-sm">
      <dt className="font-bold">Constat</dt><dd className="whitespace-pre-wrap break-words">{report.findings}</dd>
      <dt className="mt-2 font-bold">Travaux et contrôles</dt><dd className="whitespace-pre-wrap break-words">{report.actions}</dd>
      <dt className="mt-2 font-bold">Suite à donner</dt><dd className="whitespace-pre-wrap break-words">{report.next_steps}</dd>
    </dl>}
  </>;
}

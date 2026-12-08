"use client";
import { useEffect, useState } from "react";
import { Button } from "./Button";
import { plannerRequest } from "@/lib/partner-planner-browser";
import { partnerAuthError } from "@/lib/partner-browser";
import { emptyFollowup, followupDue, followupLabels, followupSchema, partProgressLabels, type CaseFollowup, type FollowupDraft, type FollowupStatus, type PartProgress } from "@/lib/partner-followup";
const input = "focus-ring mt-1 min-h-11 w-full min-w-0 border border-sanispa-line bg-white px-3 py-2 text-base font-normal";
const dateLabel = (day: string) => new Date(day + "T12:00:00Z").toLocaleDateString("fr-FR");
type Data = { followup: CaseFollowup; canManage: boolean; technicians: { id: string; name: string; active: boolean }[] };
export function PartnerCaseFollowup({ source, id }: { source: "private" | "sanispa"; id: string }) {
  const endpoint = `/api/partner/followup/${source}/${id}`;
  const [data, setData] = useState<Data | null>(null);
  const [draft, setDraft] = useState<CaseFollowup>(emptyFollowup);
  const [open, setOpen] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reload, setReload] = useState(0);
  const [remove, setRemove] = useState<string | null>(null);
  const [discard, setDiscard] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    void plannerRequest(endpoint, { signal: controller.signal }).then(value => {
      if (value && !controller.signal.aborted) { setData(value); setDraft(value.followup); setDirty(false); }
    }).catch(cause => { if (!controller.signal.aborted) setError(partnerAuthError(cause)); });
    return () => controller.abort();
  }, [endpoint, reload]);
  useEffect(() => {
    if (!dirty) return;
    function prevent(event: BeforeUnloadEvent) { event.preventDefault(); }
    window.addEventListener("beforeunload", prevent);
    return () => window.removeEventListener("beforeunload", prevent);
  }, [dirty]);
  function edit(value: Partial<FollowupDraft>) { setDraft(current => ({ ...current, ...value })); setDirty(true); setNotice(""); }
  async function save() {
    const result = followupSchema.safeParse({ status: draft.status, nextAction: draft.nextAction, dueOn: draft.dueOn, responsibleId: draft.responsibleId, parts: draft.parts });
    if (!result.success) { setError(result.error.issues[0]?.message || "Vérifiez les informations saisies."); return; }
    setBusy(true); setError(""); setNotice("");
    try {
      const value = await plannerRequest(endpoint, { payload: { expected: draft.version, value: result.data } });
      if (!value) throw new Error("Reconnectez-vous pour enregistrer le suivi.");
      setData(value); setDraft(value.followup); setDirty(false); setNotice("Suivi et pièces enregistrés.");
    } catch (cause) { setError(partnerAuthError(cause)); }
    finally { setBusy(false); }
  }
  return <section id="suivi" className="min-w-0 border border-sanispa-line bg-white p-4 sm:p-5" aria-labelledby="case-followup-heading">
    <h2 id="case-followup-heading" className="text-xl font-bold">Suivi du dossier et des pièces</h2>
    <p className="mt-1 text-sm text-sanispa-steel">Suivi interne à votre entreprise. Le planning, le compte rendu client et le stock sont gérés séparément.</p>
    {data ? <>
      <div className="my-3 space-y-1">
        <p className="font-bold">{data.followup.version ? followupLabels[data.followup.status] : "Aucun suivi complémentaire enregistré"}</p>
        {data.followup.nextAction ? <p className="whitespace-pre-wrap break-words">{data.followup.nextAction}</p> : null}
        {data.followup.dueOn && data.followup.status !== "closed" ? <p className={followupDue(data.followup) ? "font-bold text-amber-900" : "text-sm"}>{followupDue(data.followup) ? "Relance à faire" : "Relance prévue"} · {dateLabel(data.followup.dueOn)}</p> : null}
        {data.followup.parts.length ? <p className="text-sm">{data.followup.parts.length} référence(s) · {data.followup.parts.filter(part => part.status === "ready").length} prête(s) à poser</p> : null}
      </div>
      <Button type="button" variant="secondary" aria-expanded={open} onClick={() => setOpen(value => !value)}>{open ? "Réduire le suivi" : data.followup.version ? "Consulter ou modifier le suivi" : "Ajouter un suivi ou des pièces"}</Button>
      {open ? <form className="mt-4 space-y-4" onSubmit={event => { event.preventDefault(); void save(); }}>
        <fieldset disabled={busy || remove !== null || discard} className="min-w-0 space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="min-w-0 text-sm font-bold">État du suivi<select className={input} value={draft.status} onChange={event => edit({ status: event.target.value as FollowupStatus })}>{Object.entries(followupLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
            <label className="min-w-0 text-sm font-bold">Responsable du suivi<select className={input} value={draft.responsibleId ?? ""} disabled={!data.canManage} onChange={event => edit({ responsibleId: event.target.value || null })}><option value="">Responsable de l’entreprise</option>{data.technicians.map(member => <option key={member.id} value={member.id} disabled={!member.active}>{member.name}{!member.active ? " (retiré)" : ""}</option>)}</select></label>
            <label className="min-w-0 text-sm font-bold">Date de relance (facultative)<input className={input} type="date" min="2000-01-01" max="2099-12-31" value={draft.dueOn ?? ""} onChange={event => edit({ dueOn: event.target.value || null })} /></label>
          </div>
          <label className="block min-w-0 text-sm font-bold">Prochaine action<textarea className={input} rows={3} maxLength={2000} value={draft.nextAction} onChange={event => edit({ nextAction: event.target.value })} placeholder="Ex. Recevoir la pompe, puis rappeler le client pour fixer le deuxième passage." /></label>
          <div>
            <h3 className="text-lg font-bold">Pièces à prévoir</h3>
            <p className="mt-1 text-sm">Cette liste ne passe pas de commande et ne modifie pas les quantités en stock. Enregistrez les pièces utilisées dans la rubrique terrain lors du passage.</p>
            <ul className="my-3 space-y-3">{draft.parts.map((part, index) => <li key={part.id} className="min-w-0 border border-sanispa-line bg-sanispa-ice p-3">
              <fieldset className="grid min-w-0 gap-3 sm:grid-cols-2"><legend className="mb-2 font-bold">Pièce {index + 1}</legend>
                <label className="min-w-0 text-sm font-bold">Désignation<input className={input} required maxLength={180} value={part.label} onChange={event => edit({ parts: draft.parts.map(item => item.id === part.id ? { ...item, label: event.target.value } : item) })} /></label>
                <label className="min-w-0 text-sm font-bold">Référence (facultative)<input className={input} maxLength={120} value={part.reference} onChange={event => edit({ parts: draft.parts.map(item => item.id === part.id ? { ...item, reference: event.target.value } : item) })} /></label>
                <label className="min-w-0 text-sm font-bold">Quantité<input className={input} type="number" min={1} max={10000} required value={part.quantity || ""} onChange={event => edit({ parts: draft.parts.map(item => item.id === part.id ? { ...item, quantity: Number(event.target.value) } : item) })} /></label>
                <label className="min-w-0 text-sm font-bold">État de la pièce<select className={input} value={part.status} onChange={event => edit({ parts: draft.parts.map(item => item.id === part.id ? { ...item, status: event.target.value as PartProgress } : item) })}>{Object.entries(partProgressLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
              </fieldset>
              <button type="button" className="focus-ring mt-2 min-h-11 text-sm font-bold text-red-800 underline" onClick={() => setRemove(part.id)}>Retirer cette pièce</button>
            </li>)}</ul>
            <Button type="button" variant="secondary" disabled={draft.parts.length >= 50} onClick={() => edit({ parts: [...draft.parts, { id: crypto.randomUUID(), label: "", reference: "", quantity: 1, status: "needed" }] })}>Ajouter une pièce</Button>
          </div>
          {draft.status === "closed" ? <p className="text-sm">Terminer ce suivi conserve son historique et ne clôture pas le dossier client. Vous pourrez le rouvrir.</p> : null}
          {dirty ? <p className="text-sm font-bold">Modifications non enregistrées.</p> : null}
          <Button type="submit" disabled={!dirty}>{busy ? "Enregistrement…" : "Enregistrer le suivi et les pièces"}</Button>
        </fieldset>
        {remove ? <div role="alert" className="border border-sanispa-line p-3"><p>Retirer cette pièce de la liste ? Le changement sera appliqué à l’enregistrement du suivi.</p><div className="mt-2 flex flex-wrap gap-3"><Button type="button" onClick={() => { edit({ parts: draft.parts.filter(part => part.id !== remove) }); setRemove(null); }}>Retirer de la liste</Button><Button type="button" variant="secondary" onClick={() => setRemove(null)}>Conserver</Button></div></div> : null}
        {data.followup.history?.length ? <details className="border-t border-sanispa-line pt-3"><summary className="min-h-11 cursor-pointer font-bold">Historique du suivi</summary><ul className="space-y-2 text-sm">{data.followup.history.map((event, index) => <li key={index}><p className="font-bold">{new Date(event.at).toLocaleString("fr-FR", { timeZone: "Europe/Paris" })} · {followupLabels[event.status]}</p><p className="whitespace-pre-wrap break-words">{event.action || "Pièces ou responsable mis à jour."}</p>{event.parts?.length ? <ul>{event.parts.map(part => <li key={part.id} className="break-words">{part.quantity} × {part.label} · {partProgressLabels[part.status]}</li>)}</ul> : null}</li>)}</ul></details> : null}
      </form> : null}
    </> : !error ? <p role="status">Chargement du suivi…</p> : null}
    {error ? <div className="mt-3"><p role="alert" className="whitespace-pre-wrap text-red-800">{error}</p><button type="button" disabled={busy} className="focus-ring min-h-11 font-bold underline" onClick={() => dirty ? setDiscard(true) : setReload(value => value + 1)}>Recharger le suivi enregistré</button></div> : null}
    {discard ? <div role="alert" className="mt-3 border border-sanispa-line p-3"><p>Recharger abandonnera vos modifications non enregistrées.</p><div className="mt-2 flex flex-wrap gap-3"><Button type="button" onClick={() => { setDiscard(false); setReload(value => value + 1); }}>Abandonner et recharger</Button><Button type="button" variant="secondary" onClick={() => setDiscard(false)}>Garder ma saisie</Button></div></div> : null}
    {notice ? <p role="status" className="mt-3 font-bold text-emerald-800">{notice}</p> : null}
  </section>;
}

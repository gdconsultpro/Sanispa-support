"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { Button, ButtonLink } from "@/components/Button";
import { PartnerNavigation } from "@/components/PartnerNavigation";
import { ServiceCategories, useServiceCategory } from "@/components/ServiceCategories";
import { useProfessionalAccount } from "@/components/ProfessionalAccountLink";
import { partnerAuthError } from "@/lib/partner-browser";
import { plannerRequest } from "@/lib/partner-planner-browser";
import { followupCasePath, followupDue, followupFilters, followupLabels, partProgressLabels, type FollowupCase, type FollowupFilter } from "@/lib/partner-followup";
type Data = { items: FollowupCase[]; total: number; technicians: { id: string; name: string; active: boolean }[] };
const input = "focus-ring mt-1 min-h-11 w-full min-w-0 border border-sanispa-line bg-white px-3 py-2 text-base font-normal";
export default function FollowupPage() {
  const access = useProfessionalAccount();
  const category = useServiceCategory();
  const [status, setStatus] = useState<FollowupFilter>("all");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState<Data | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const owner = access.status === "partner" && access.role !== "technician";
  useEffect(() => {
    if (!owner) return;
    const controller = new AbortController();
    setBusy(true); setError("");
    const params = new URLSearchParams({ status, category, search: query, offset: String(offset) });
    void plannerRequest("/api/partner/followup?" + params, { signal: controller.signal }).then(value => {
      if (value && !controller.signal.aborted) setData(current => ({ ...value, items: offset && current ? [...current.items, ...value.items] : value.items }));
    }).catch(cause => { if (!controller.signal.aborted) setError(partnerAuthError(cause)); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [owner, status, category, query, offset, revision]);
  useEffect(() => { setOffset(0); setData(null); }, [category]);
  function filter(value: FollowupFilter) { setStatus(value); setOffset(0); setData(null); }
  return <AppShell compact>
    <PartnerNavigation current="Suivi dossiers & pièces" />
    <h1 className="text-3xl font-bold">Suivi dossiers & pièces</h1>
    {access.status === "checking" ? <p role="status">Vérification de votre accès…</p> : !owner ? <p>Cette vue est réservée au responsable. Retrouvez le suivi de vos dossiers dans <Link href="/partenaire/interventions" className="font-bold underline">Mes interventions</Link>.</p> : <>
      <p className="mt-2">Les dossiers à planifier et les suivis enregistrés sont réunis ici, toutes dates confondues.</p>
      <ServiceCategories />
      <section className="mt-4 min-w-0 border border-sanispa-line bg-white p-4 sm:p-5">
        <div className="grid gap-3 md:grid-cols-2">
          <label className="min-w-0 text-sm font-bold">Afficher<select className={input} value={status} onChange={event => filter(event.target.value as FollowupFilter)}>{Object.entries(followupFilters).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
          <form onSubmit={event => { event.preventDefault(); setQuery(search.trim()); setOffset(0); setData(null); setRevision(value => value + 1); }} className="flex items-end gap-2"><label className="min-w-0 flex-1 text-sm font-bold">Rechercher<input className={input} type="search" value={search} maxLength={140} onChange={event => setSearch(event.target.value)} placeholder="Client, ville, action ou pièce" /></label><Button type="submit" disabled={busy}>Rechercher</Button></form>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button type="button" variant={status === "overdue" ? "primary" : "secondary"} onClick={() => filter("overdue")}>Relances à faire</Button>
          <Button type="button" variant={status === "waiting_parts" ? "primary" : "secondary"} onClick={() => filter("waiting_parts")}>En attente de pièces</Button>
          <Button type="button" variant={status === "parts_ready" ? "primary" : "secondary"} onClick={() => filter("parts_ready")}>Pièces prêtes</Button>
          <Button type="button" variant="secondary" disabled={busy} onClick={() => { setOffset(0); setData(null); setRevision(value => value + 1); }}>Actualiser</Button>
        </div>
        {error ? <p role="alert" className="mt-3 text-red-800">{error}</p> : null}
        {data ? <>
          <p role="status" className="my-3 font-bold">{data.total} dossier(s)</p>
          <ul className="space-y-4">{data.items.map(item => {
            const followup = item.followup;
            const responsible = data.technicians.find(member => member.id === followup.responsibleId);
            return <li key={item.source + item.id} className="min-w-0 border border-sanispa-line bg-sanispa-ice p-4 sm:p-5">
              <div className="flex flex-wrap justify-between gap-2"><h2 className="break-words text-xl font-bold">{item.customer}</h2><span className="font-bold">{followupLabels[followup.status]}</span></div>
              <p className="mt-1 break-words text-sm">{item.title} · {item.source === "sanispa" ? "Dossier SANISPA" : "Mon entreprise"}</p>
              <p className="break-words text-sm">{item.address}</p>
              <p className="mt-2 text-sm font-bold">Responsable : {responsible ? responsible.name + (!responsible.active ? " (retiré · à réaffecter)" : "") : "Responsable de l’entreprise"}</p>
              {followup.nextAction ? <p className="mt-2 whitespace-pre-wrap break-words">{followup.nextAction}</p> : <p className="mt-2 text-sm">Prochaine action à renseigner dans la fiche.</p>}
              {followup.dueOn && followup.status !== "closed" ? <p className={followupDue(followup) ? "mt-2 font-bold text-amber-900" : "mt-2 text-sm"}>{followupDue(followup) ? "Relance à faire" : "Relance prévue"} · {new Date(followup.dueOn + "T12:00:00Z").toLocaleDateString("fr-FR")}</p> : null}
              {followup.parts.length ? <ul className="my-3 space-y-2 border-t border-sanispa-line pt-3">{followup.parts.map(part => <li key={part.id} className="break-words text-sm"><strong>{part.quantity} × {part.label}</strong>{part.reference ? " · " + part.reference : ""}<span className="ml-2 font-semibold">{partProgressLabels[part.status]}</span></li>)}</ul> : null}
              {item.startsAt ? <p className="my-2 text-sm">Rendez-vous : {new Date(item.startsAt).toLocaleString("fr-FR", { timeZone: "Europe/Paris", dateStyle: "medium", timeStyle: "short" })}</p> : null}
              <div className="mt-3"><ButtonLink href={followupCasePath(item) + "#suivi"}>Ouvrir le dossier et son suivi</ButtonLink></div>
            </li>;
          })}</ul>
          {!data.total ? <p>Aucun dossier pour cette sélection.</p> : null}
          {data.items.length < data.total ? <div className="mt-4"><Button type="button" variant="secondary" disabled={busy} onClick={() => setOffset(data.items.length)}>Afficher les dossiers suivants</Button></div> : null}
        </> : null}
        {busy ? <p role="status" className="mt-3">Chargement du suivi…</p> : null}
      </section>
    </>}
  </AppShell>;
}

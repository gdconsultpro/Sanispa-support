"use client";

import { usePartnerLiveRefresh } from "./usePartnerLiveRefresh";
import { PartnerPersonalAbsences } from "./PartnerPersonalAbsences";
import { usePathname } from "next/navigation";
import { useProfessionalAccount } from "./ProfessionalAccountLink";
import { toFieldPath } from "@/lib/partner-interface";
import { MapPin, Phone } from "lucide-react";
import { useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { Button, ButtonLink } from "@/components/Button";
import { PartnerVisitUnplan } from "@/components/PartnerVisitUnplan";
import { PartnerNavigation } from "@/components/PartnerNavigation";
import { partnerAuthError } from "@/lib/partner-browser";
import { partnerCalendarRange, partnerDayRange, shiftPartnerDay, type PartnerDay, type PartnerDayAppointment } from "@/lib/partner-day";
import { plannerRequest } from "@/lib/partner-planner-browser";
import { partnerDirections, partnerPrivateVisitPath } from "@/lib/partner-planner";
import { workStatusLabels } from "@/lib/partner-workspace";

const emptyLabels = {
  today: "Aucun rendez-vous prévu ce jour.",
  week: "Aucun rendez-vous prévu cette semaine.",
  upcoming: "Aucune intervention à venir.",
  history: "Aucune intervention passée.",
};
type ScheduleView = keyof typeof emptyLabels;
const dateLabel = new Intl.DateTimeFormat("fr-FR", { dateStyle: "full", timeZone: "Europe/Paris" });
const timeLabel = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });
const linkClass = "focus-ring inline-flex min-h-11 items-center gap-1.5 rounded-full border border-sanispa-line bg-white px-3 py-2 text-sm font-bold text-sanispa-blue";
const fieldClass = "mt-1 w-full min-w-0 border border-sanispa-line bg-white px-3 py-2 text-base text-sanispa-blue";
const card = "min-w-0 rounded-2xl border border-sanispa-line bg-white p-4 shadow-soft sm:p-5";

export function PartnerAppointments(props: { personalSchedule?: boolean; daily?: boolean }) {
  return <CategorizedAppointments {...props} />;
}

function CategorizedAppointments({ personalSchedule = false, daily = false }: { personalSchedule?: boolean; daily?: boolean }) {
  const access = useProfessionalAccount();
  const terrain = usePathname().startsWith("/terrain");
  const fieldAccount = terrain || access.status === "partner" && access.role === "technician";
  const [view, setView] = useState<ScheduleView>(personalSchedule ? "upcoming" : daily ? "today" : "week");
  const [selectedDay,setSelectedDay]=useState(()=>partnerDayRange(new Date()).day);
  const [editingAbsence,setEditingAbsence]=useState(false);
  const [removingAbsence,setRemovingAbsence]=useState<string|null>(null);
  const [savingAbsence,setSavingAbsence]=useState(false);
  const [cursor, setCursor] = useState<Pick<PartnerDay["appointments"][number], "starts_at" | "id"> | null>(null);
  const [workspace, setWorkspace] = useState<PartnerDay | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  usePartnerLiveRefresh(setRevision,!cursor && !loading && !editingAbsence && !removingAbsence && !savingAbsence);
  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ view });
    query.set("day",selectedDay);
    if (cursor) {
      query.set("start", cursor.starts_at);
      query.set("id", cursor.id);
    }
    void plannerRequest("/api/partner/day?" + query, { signal: controller.signal }).then((result: PartnerDay | null) => {
      if (!result || controller.signal.aborted) return;
      setWorkspace(previous => cursor && previous
        ? { ...result, appointments: [...previous.appointments, ...result.appointments] } : result);
    }).catch(cause => {
      if (!controller.signal.aborted) setError(partnerAuthError(cause));
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [view, cursor, revision, selectedDay, personalSchedule, daily]);

  function refresh(next = view) {
    setWorkspace(null);
    setCursor(null);
    setError("");
    setLoading(true);
    setView(next);
    setRevision(value => value + 1);
  }

  function renderAppointment(item:PartnerDayAppointment) {
          const phone = item.phone?.replace(/[^+\d]/g, "");
          const originalPath = item.source === "sanispa" ? "/partenaire/interventions/" + item.id : partnerPrivateVisitPath(item.id);
          const field = fieldAccount ? toFieldPath(originalPath) : originalPath;
          return <li key={item.source + item.id} className="field-appointment">
            <div className="field-appointment-time">{timeLabel.format(new Date(item.starts_at))}<small>{timeLabel.format(new Date(item.ends_at))}</small></div>
            <div className="min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <p className="font-bold text-sanispa-blue">{personalSchedule || view === "week" ? dateLabel.format(new Date(item.starts_at)) + " · " : ""}{timeLabel.format(new Date(item.starts_at))} – {timeLabel.format(new Date(item.ends_at))}</p>
              <span className="rounded-md bg-sanispa-ice px-2 py-1 font-bold">{workStatusLabels[item.status]}</span>
            </div>
            <h2 className="mt-3 break-words font-bold">{item.customer}</h2>
            <p className="field-appointment-title break-words">{item.title}{item.source === "sanispa" ? " · SANISPA" : ""}</p>
            {workspace?.scope === "team" ? <p className="mt-1 break-words text-sm font-bold">{item.technician ?? "À affecter"}</p> : null}
            {item.address ? <p className="mt-1 break-words text-sm">{item.address}</p> : null}
            <div className="field-appointment-actions">
              {phone ? <a className={linkClass} href={"tel:" + phone}><Phone size={16} aria-hidden="true" />Appeler</a> : null}
              {item.address ? <a className={linkClass} href={partnerDirections(item.address)} target="_blank" rel="noreferrer">
                <MapPin size={16} aria-hidden="true" />Itinéraire
              </a> : null}
              <a className="field-open" href={field}>Ouvrir l’intervention →</a>
              {item.canUnplan ? <PartnerVisitUnplan requireReason decline onUnplan={async details => {
                const result = await plannerRequest("/api/partner/day/unplan", {
                  payload: { source: item.source, id: item.id, expected_at: item.version, decline: true, ...details },
                });
                if (result?.saved) {
                  setNotice("Intervention déclinée. Elle est remise au responsable pour réaffectation.");
                  refresh();
                }
              }} /> : null}
            </div>
            </div>
          </li>;
  }

  return <AppShell compact>
    {personalSchedule ? <PartnerNavigation current="Interventions" /> : null}
    <header className="mb-4">
      <h1 className="text-3xl font-bold">{personalSchedule ? "Mes interventions" : daily ? "Ma journée" : "Mon planning"}</h1>
      {!personalSchedule && workspace ? <p className="mt-1 capitalize">{view==="week"?"Du ":""}{dateLabel.format(new Date(workspace.day+"T12:00:00Z"))}{view==="week"&&workspace.days?.length?" au "+dateLabel.format(new Date(workspace.days.at(-1)+"T12:00:00Z")):""}</p>:null}
    </header>
    {!cursor ? <p className="mb-3 text-xs text-sanispa-steel">Planning actualisé automatiquement chaque minute et à votre retour sur l’application.</p> : null}
    {daily ? <>
      <div className="mb-3 flex justify-between gap-2"><Button variant="secondary" onClick={()=>{setSelectedDay(day=>shiftPartnerDay(day,-7));refresh();}} aria-label="Semaine précédente">‹</Button><Button variant="secondary" onClick={()=>{setSelectedDay(partnerDayRange(new Date()).day);refresh();}}>Aujourd’hui</Button><Button variant="secondary" onClick={()=>{setSelectedDay(day=>shiftPartnerDay(day,7));refresh();}} aria-label="Semaine suivante">›</Button></div>
      <div className="field-day-strip" role="group" aria-label="Jours de la semaine">{partnerCalendarRange(selectedDay,"week").days.map(day=><button key={day} type="button" aria-pressed={day===selectedDay} onClick={()=>{setSelectedDay(day);refresh();}}><span>{new Intl.DateTimeFormat("fr-FR",{weekday:"short",timeZone:"Europe/Paris"}).format(new Date(day+"T12:00Z"))}</span><strong>{Number(day.slice(-2))}</strong></button>)}</div>
    </> : null}
    {daily?<div className="mb-4"><ButtonLink variant="secondary" href={fieldAccount ? "/terrain/planning?periode=week" : "/partenaire/planning?periode=week"}>Voir mon planning de la semaine</ButtonLink></div>:null}
    {!personalSchedule&&!daily?<section className="mb-4 grid gap-3" aria-label="Période de mon planning">
      <div className="flex flex-wrap gap-2"><Button type="button" variant={view==="today"?"primary":"secondary"} disabled={editingAbsence||savingAbsence||Boolean(removingAbsence)} aria-pressed={view==="today"} onClick={()=>refresh("today")}>Jour</Button><Button type="button" variant={view==="week"?"primary":"secondary"} disabled={editingAbsence||savingAbsence||Boolean(removingAbsence)} aria-pressed={view==="week"} onClick={()=>refresh("week")}>Semaine</Button></div>
      <div className="flex flex-wrap items-end gap-2">
        <Button type="button" disabled={editingAbsence||savingAbsence||Boolean(removingAbsence)} variant="secondary" aria-label={view==="week"?"Semaine précédente":"Jour précédent"} onClick={()=>{setSelectedDay(day=>shiftPartnerDay(day,view==="week"?-7:-1));refresh();}}>‹</Button>
        <label className="min-w-0">Date du planning<input type="date" disabled={editingAbsence||savingAbsence||Boolean(removingAbsence)} className={fieldClass} value={selectedDay} onChange={event=>{if(event.target.value){setSelectedDay(event.target.value);refresh();}}}/></label>
        <Button type="button" disabled={editingAbsence||savingAbsence||Boolean(removingAbsence)} variant="secondary" aria-label={view==="week"?"Semaine suivante":"Jour suivant"} onClick={()=>{setSelectedDay(day=>shiftPartnerDay(day,view==="week"?7:1));refresh();}}>›</Button>
        <Button type="button" disabled={editingAbsence||savingAbsence||Boolean(removingAbsence)} variant="secondary" onClick={()=>{setSelectedDay(partnerDayRange(new Date()).day);refresh();}}>{view==="week"?"Cette semaine":"Aujourd’hui"}</Button>
      </div>
      {workspace?.scope==="personal"?<PartnerPersonalAbsences day={selectedDay} onEditing={setEditingAbsence} onSaved={day=>{setSelectedDay(day);setNotice("Indisponibilité enregistrée et visible par le responsable.");refresh();}}/>:null}
    </section>:null}
    <p className="mb-4 text-sm text-sanispa-steel">SAV et installations réunis · {workspace?.scope === "team" ? "Interventions de votre entreprise" : "Vos interventions affectées"}</p>
    {personalSchedule ? <div className="mb-4 flex flex-wrap gap-2" aria-label="Période des interventions">
      <Button type="button" variant={view === "upcoming" ? "primary" : "secondary"} aria-pressed={view === "upcoming"} onClick={() => refresh("upcoming")}>À venir</Button>
      <Button type="button" variant={view === "history" ? "primary" : "secondary"} aria-pressed={view === "history"} onClick={() => refresh("history")}>Historique</Button>
    </div> : null}
    {notice ? <p role="status" className="mb-3 rounded-lg bg-emerald-50 p-3 text-sm font-bold text-emerald-900">{notice}</p> : null}
    {!workspace && !error ? <p role="status">Chargement des rendez-vous…</p> : null}
    {error ? <div className="rounded-lg bg-red-50 p-3">
      <p role="alert" className="text-red-800">{error}</p>
      <Button type="button" variant="secondary" className="mt-2" onClick={() => {
        setError("");
        setLoading(true);
        setRevision(value => value + 1);
      }}>Réessayer</Button>
    </div> : null}
    {workspace?.scope === "unlinked" ? <section className={card}>
      <p className="font-bold">Votre compte est en attente de rattachement au planning.</p>
      <p className="mt-1 text-sm">Le responsable de votre entreprise peut l’associer à votre ligne de technicien.</p>
    </section> : null}
    {workspace && workspace.scope !== "unlinked" ? <>
      {workspace.scope === "team" ? <div className="mb-3 flex flex-wrap items-center gap-3">
        <strong>Rendez-vous de l’équipe</strong>
        <ButtonLink variant="secondary" href={fieldAccount ? "/terrain/planning" : "/partenaire/planning"}>Ouvrir le planning</ButtonLink>
      </div> : null}
      {!personalSchedule && workspace.days ? <div className="grid gap-4">
        {workspace.days.map(day=>{
          const range=partnerCalendarRange(day,"today");
          const appointments=workspace.appointments.filter(item=>Date.parse(item.starts_at)<Date.parse(range.to)&&Date.parse(item.ends_at)>Date.parse(range.from));
          const absences=(workspace.absences||[]).filter(item=>Date.parse(item.starts_at)<Date.parse(range.to)&&Date.parse(item.ends_at)>Date.parse(range.from));
          return <section key={day} aria-label={dateLabel.format(new Date(day+"T12:00:00Z"))} className="min-w-0 border border-sanispa-line bg-sanispa-ice/40 p-3 sm:p-4">
            <h2 className="mb-3 text-lg font-bold capitalize">{dateLabel.format(new Date(day+"T12:00:00Z"))}</h2>
            {absences.map(absence=><div key={absence.id} className="mb-3 border-l-4 border-amber-500 bg-amber-50 p-3 text-amber-950">
              <p className="font-bold">Indisponible · {absence.label||"Créneau bloqué"}</p>
              <p className="text-sm">{dateLabel.format(new Date(absence.starts_at))} {timeLabel.format(new Date(absence.starts_at))} → {dateLabel.format(new Date(absence.ends_at))} {timeLabel.format(new Date(absence.ends_at))}</p>
              {removingAbsence===absence.id?<div className="mt-2 flex flex-wrap items-center gap-2"><span>Rendre ce créneau disponible ?</span><Button type="button" variant="secondary" disabled={savingAbsence} onClick={async()=>{setSavingAbsence(true);setError("");try{await plannerRequest("/api/partner/day/absences",{payload:{action:"remove",id:absence.id}});setRemovingAbsence(null);setNotice("Indisponibilité retirée.");refresh();}catch(cause){setError(partnerAuthError(cause));}finally{setSavingAbsence(false);}}}>Confirmer le retrait</Button><Button type="button" variant="secondary" disabled={savingAbsence} onClick={()=>setRemovingAbsence(null)}>Garder le créneau bloqué</Button></div>:<Button type="button" className="mt-2" variant="secondary" onClick={()=>setRemovingAbsence(absence.id)}>Retirer l’indisponibilité</Button>}
            </div>)}
            {appointments.length?<ol className="grid gap-3">{appointments.map(renderAppointment)}</ol>:<p className="text-sm text-sanispa-steel">Aucune intervention prévue.</p>}
          </section>;
        })}
      </div>:workspace.appointments.length?<ol className="grid gap-3">{workspace.appointments.map(renderAppointment)}</ol>:<p className={card}>{emptyLabels[view]}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {workspace.more ? <Button type="button" variant="secondary" disabled={loading || Boolean(error)} onClick={() => {
          const last = workspace.appointments.at(-1);
          if (!last) return;
          setLoading(true);
          setCursor({ starts_at: last.starts_at, id: last.id });
        }}>{loading ? "Chargement…" : "Voir plus d’interventions"}</Button> : null}
        <Button type="button" disabled={editingAbsence||savingAbsence||Boolean(removingAbsence)} variant="secondary" onClick={() => refresh()}>{personalSchedule ? "Actualiser mes interventions" : daily ? "Actualiser ma journée" : "Actualiser mon planning"}</Button>
      </div>
    </> : null}
    {!personalSchedule ? <div className="mt-6"><PartnerNavigation current={daily?"Ma journée":"Planning"} /></div> : null}
  </AppShell>;
}

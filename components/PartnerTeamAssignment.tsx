"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/Button";
import { partnerAuthError } from "@/lib/partner-browser";
import type { PartnerTeamLinks } from "@/lib/partner-day";
import { plannerRequest, PlannerRequestError } from "@/lib/partner-planner-browser";

const endpoint = "/api/partner/planning/team";

export function PartnerTeamAssignment({ refresh }: { refresh: number }) {
  const [open, setOpen] = useState(false);
  const [team, setTeam] = useState<PartnerTeamLinks | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [inviteName,setInviteName]=useState("");
  const [inviteEmail,setInviteEmail]=useState("");
  const [inviteLine,setInviteLine]=useState("");
  async function invite(event:FormEvent<HTMLFormElement>) {
    event.preventDefault(); if(busy)return;setBusy(true);setError("");setMessage("");
    try {
      if(await plannerRequest(endpoint+"/invitations",{payload:{name:inviteName,email:inviteEmail,technician_id:inviteLine}})) {
        setMessage("Invitation envoyée. Le technicien doit ouvrir son e-mail pour activer son accès personnel.");
        setInviteName("");setInviteEmail("");setInviteLine("");
      }
    } catch(cause){setError(partnerAuthError(cause));}
    finally{setBusy(false);setRevision(value=>value+1);}
  }
  async function cancelInvitation(id:string) {
    if(busy)return;setBusy(true);setError("");
    try{if(await plannerRequest(endpoint+"/invitations",{method:"DELETE",payload:{id}})){setMessage("Invitation annulée. Elle ne permet plus de rejoindre votre entreprise.");setRevision(value=>value+1);}}
    catch(cause){setError(partnerAuthError(cause));}finally{setBusy(false);}
  }
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void plannerRequest(endpoint, { signal: controller.signal }).then(result => {
      if (result && !controller.signal.aborted) setTeam(result);
    }).catch(cause => { if (!controller.signal.aborted) setError(partnerAuthError(cause)); });
    return () => controller.abort();
  }, [open, refresh, revision]);

  async function save(event: FormEvent<HTMLFormElement>, member: PartnerTeamLinks["accounts"][number]) {
    event.preventDefault();
    if (busy) return;
    const selected = new FormData(event.currentTarget).get("line") || null;
    if (selected === member.technician_id) return;
    setError("");
    setMessage("");
    setBusy(true);
    try {
      if (await plannerRequest(endpoint, { payload: { user_id: member.user_id, technician_id: selected, expected: member.technician_id } })) {
        setMessage("Rattachement enregistré.");
        setRevision(value => value + 1);
      }
    } catch (cause) {
      setError(partnerAuthError(cause));
      if (cause instanceof PlannerRequestError && cause.status === 409) setRevision(value => value + 1);
    } finally { setBusy(false); }
  }

  return <details className="my-4 min-w-0 rounded-xl border border-sanispa-line bg-sanispa-ice p-3 sm:p-4"
    onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="focus-ring cursor-pointer font-bold">Comptes techniciens</summary>
    <p className="mt-2 text-sm">Associez chaque compte à sa ligne du planning pour remplir sa vue « Ma journée ».</p>
    {error ? <div className="mt-2 text-sm text-red-800"><p role="alert">{error}</p>
      {!team ? <button type="button" className="min-h-11 font-bold underline" onClick={() => { setError(""); setRevision(value => value + 1); }}>Réessayer</button> : null}
    </div> : null}
    {message ? <p role="status" className="mt-2 text-sm font-bold text-emerald-800">{message}</p> : null}
    {open && !team && !error ? <p role="status" className="mt-2 text-sm">Chargement des comptes…</p> : null}
    {team && !team.accounts.length ? <p className="mt-2 text-sm">Invitez vos techniciens ci-dessous. Chacun activera son accès depuis sa propre adresse e-mail.</p> : null}
    {team && !team.technicians.length ? <p className="mt-2 text-sm">Ajoutez les lignes de vos techniciens depuis la grille du planning.</p> : null}
    {team && team.technicians.some(line=>!team.accounts.some(account=>account.technician_id===line.id)) ? <form onSubmit={event=>void invite(event)} className="my-4 grid gap-3 rounded-lg border border-sanispa-line bg-white p-4">
      <h3 className="font-bold">Inviter un technicien</h3>
      <p className="text-sm">Cet accès donne uniquement son planning et les dossiers de ses interventions. Le technicien ne pourra pas administrer votre entreprise ni voir les interventions de ses collègues.</p>
      <label className="text-sm font-bold">Ligne du planning<select required value={inviteLine} onChange={event=>setInviteLine(event.target.value)} className="focus-ring mt-1 block min-h-11 w-full rounded border p-3">
        <option value="">Choisir une ligne</option>{team.technicians.filter(line=>!team.accounts.some(account=>account.technician_id===line.id)).map(line=><option key={line.id} value={line.id}>{line.name}</option>)}
      </select></label>
      <label className="text-sm font-bold">Nom et prénom du technicien<input required maxLength={100} value={inviteName} onChange={event=>setInviteName(event.target.value)} autoComplete="off" className="focus-ring mt-1 block min-h-11 w-full rounded border p-3" /></label>
      <label className="text-sm font-bold">Son adresse e-mail personnelle<input required type="email" maxLength={254} value={inviteEmail} onChange={event=>setInviteEmail(event.target.value)} autoComplete="off" className="focus-ring mt-1 block min-h-11 w-full rounded border p-3" /></label>
      <Button type="submit" disabled={busy}>{busy?"Envoi en cours…":"Envoyer l’invitation au technicien"}</Button>
    </form> : null}
    {team?.invitations?.length ? <div className="my-4"><h3 className="font-bold">Invitations en attente</h3><ul className="divide-y divide-sanispa-line">{team.invitations.map(invitation=><li key={invitation.id} className="py-3 text-sm">
      <p className="font-bold">{invitation.name} · {invitation.email}</p><p>{invitation.sent_at?"E-mail envoyé, activation attendue":"Envoi non confirmé : réessayez"}</p>
      <button type="button" disabled={busy} className="focus-ring mr-4 min-h-11 font-bold underline" onClick={()=>{setInviteName(invitation.name);setInviteEmail(invitation.email);setInviteLine(invitation.technician_id);setMessage("Vérifiez les coordonnées puis confirmez l’envoi. L’ancienne invitation sera remplacée.");}}>Préparer un nouvel envoi</button>
      <button type="button" disabled={busy} className="focus-ring min-h-11 font-bold underline" onClick={()=>void cancelInvitation(invitation.id)}>Annuler l’invitation</button>
    </li>)}</ul></div> : null}
    {team?.accounts.length ? <ul className="mt-2 divide-y divide-sanispa-line">
      {team.accounts.map(member => <li key={member.user_id} className="py-2">
        <form key={member.technician_id ?? "unlinked"} onSubmit={event => void save(event, member)}>
          <fieldset disabled={busy || !member.active && !member.technician_id} className="flex flex-wrap items-end gap-2">
            <label className="min-w-0 flex-1 text-sm font-bold">{member.name}{member.active ? "" : " · Accès désactivé"}
              <select name="line" aria-label={"Ligne du planning pour " + member.name} defaultValue={member.technician_id ?? ""}
                className="focus-ring mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-sanispa-line bg-white px-2 py-2 text-base">
                <option value="">Aucune ligne associée</option>
                {team.technicians.map(line => <option key={line.id} value={line.id}
                  disabled={(!member.active || team.accounts.some(account => account.user_id !== member.user_id && account.technician_id === line.id)) && member.technician_id !== line.id}>{line.name}</option>)}
              </select>
            </label>
            <Button type="submit" variant="secondary" aria-label={"Enregistrer le rattachement de " + member.name}>Enregistrer</Button>
          </fieldset>
        </form>
      </li>)}
    </ul> : null}
  </details>;
}

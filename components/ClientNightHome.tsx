"use client";
import { SpaActionCard } from "./SpaActionCard";
import { installationLabel } from "@/lib/display-labels";
export function ClientNightHome({ firstName, spa, onInformation, children, hasDraft }: {
  firstName: string; spa?: { brand: string; model: string | null; spa_year: string | null; installation_type: string | null };
  onInformation: () => void; children?: React.ReactNode; hasDraft: boolean;
}) {
  const label = spa ? [spa.brand, spa.model].filter(Boolean).join(" ") : "Mon spa";
  const details = spa ? [spa.spa_year, spa.installation_type && installationLabel(spa.installation_type)].filter(Boolean).join(" · ") : "";
  return <section className="night-home spa-app-page">
    <header className="spa-app-heading">{firstName.trim() ? <p>Bonjour {firstName.trim()}</p> : null}<h1>Mon spa</h1></header>
    <div className="spa-action-list">
      <SpaActionCard title={label} detail={details || undefined} description={spa ? "Informations, notices et documents de mon spa." : "Ajouter mon spa et retrouver ses informations."} illustration="spa" onClick={onInformation} />
      <SpaActionCard href={hasDraft ? "/diagnostic?new=1" : "/diagnostic"} title="Intervention SAV" description="Déclarer une panne et faire réparer mon spa." illustration="repair" />
      <SpaActionCard href="/installation" title="Installation & mise en service" description="Préparer les accès et l’arrivée de mon spa." illustration="installation" />
    </div>
    {children ? <section className="night-followup spa-app-followup"><h2>À suivre</h2>{children}</section> : null}
  </section>;
}

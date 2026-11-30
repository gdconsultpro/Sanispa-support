"use client";
import { ButtonLink } from "./Button";
import { installationLabel } from "@/lib/display-labels";
export function ClientNightHome({ firstName, spa, onInformation, children, hasDraft }: {
  firstName: string; spa?: { brand: string; model: string | null; spa_year: string | null; installation_type: string | null };
  onInformation: () => void; children?: React.ReactNode; hasDraft: boolean;
}) {
  const label = spa ? [spa.brand, spa.model].filter(Boolean).join(" ") : "Mon spa";
  return <section className="night-home">
    <header className="night-home-heading">{firstName.trim() ? <p>Bonjour {firstName.trim()}</p> : null}<h1>Votre spa,<br className="sm:hidden" /> simplement.</h1></header>
    <div className="night-home-grid"><div>
      <section className="night-spa-card" aria-label="Votre spa">
        <p className="night-eyebrow">Votre équipement</p><h2>{label}</h2>
        <p>{spa ? [spa.spa_year, spa.installation_type && installationLabel(spa.installation_type)].filter(Boolean).join(" · ") || "Retrouvez les informations de votre spa." : "Ajoutez votre spa pour garder ses informations à portée de main."}</p>
        <button type="button" onClick={onInformation} className="night-text-action focus-ring">Informations et documents</button>
      </section>
      <div className="night-main-actions"><ButtonLink href={hasDraft ? "/diagnostic?new=1" : "/diagnostic"}>Déclarer une panne</ButtonLink><ButtonLink href="/installation" variant="secondary">Installer mon spa</ButtonLink></div>
    </div>
    {children ? <section className="night-followup"><h2>À suivre</h2>{children}</section> : <section className="night-glass night-followup"><h2>Un espace pour votre spa</h2><p>Retrouvez ici la prochaine étape de vos demandes et vos rendez-vous dès qu’ils sont confirmés.</p></section>}
    </div>
  </section>;
}

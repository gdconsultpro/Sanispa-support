import Link from "next/link";
import { AuthArrival } from "@/components/AuthArrival";
import { AppShell } from "@/components/AppShell";
import { DeclarationEntry } from "@/components/DeclarationEntry";
export default function HomePage() {
  return <AppShell>
    <AuthArrival />
    <section className="night-welcome">
      <h1>Votre spa,<br />simplement.</h1>
      <p>Une aide pour vos pannes, votre installation et l’entretien de votre spa. Tout votre suivi au même endroit.</p>
      <div className="night-welcome-grid">
        <section className="night-spa-card">
          <p className="night-eyebrow">Votre accompagnement spa</p>
          <h2>De quoi avez-vous besoin ?</h2>
          <p>Décrivez votre besoin, ajoutez vos photos et retrouvez la suite dans votre espace.</p>
          <div className="night-main-actions"><DeclarationEntry home /></div>
        </section>
        <aside className="night-glass night-welcome-help">
          <div><h2>Intervention SAV</h2><p>Décrivez ce que vous observez. Vos informations et photos aident à préparer la prise en charge.</p></div>
          <div><h2>Installation &amp; mise en service</h2><p>Préparez les accès et la manutention avec des photos et, idéalement, une vidéo du trajet.</p></div>
          <div><h2>Votre spa, à portée de main</h2><p>Retrouvez vos demandes, rendez-vous, documents et rappels.</p><Link className="night-text-action focus-ring" href="/espace-client">Ouvrir mon espace</Link></div>
        </aside>
      </div>
      <Link href="/diagnostic?new=1&problemType=demenagement" className="night-text-action focus-ring mt-4">Je souhaite déménager mon spa</Link>
    </section>
  </AppShell>;
}

import { AuthArrival } from "@/components/AuthArrival";
import { AppShell } from "@/components/AppShell";
import { DeclarationEntry } from "@/components/DeclarationEntry";
import { SpaActionCard } from "@/components/SpaActionCard";
export default function HomePage() {
  return <AppShell compact>
    <AuthArrival />
    <section className="night-welcome spa-app-page">
      <header className="spa-app-heading"><h1>Mon spa</h1><p>De quoi avez-vous besoin ?</p></header>
      <div className="spa-action-list">
        <SpaActionCard href="/espace-client" title="Mon espace spa" description="Mes demandes, mes documents et mon entretien." illustration="spa" />
        <DeclarationEntry cards />
        <SpaActionCard href="/diagnostic?new=1&problemType=demenagement" title="Déménager mon spa" description="Préparer le transport vers son nouvel emplacement." illustration="installation" />
      </div>
    </section>
  </AppShell>;
}

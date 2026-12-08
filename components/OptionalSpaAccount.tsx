import Link from "next/link";
import { paymentsPaused } from "@/lib/commercial-mode";
export function OptionalSpaAccount() {
  return <section className="mt-8 space-y-4 border-t border-sanispa-line pt-6" aria-labelledby="optional-spa-account">
    <h2 id="optional-spa-account" className="text-2xl font-semibold">Et pour prendre soin de votre spa toute l’année ?</h2>
    <p>La création d’un compte est facultative. Elle permet de retrouver votre carnet de bord, les rappels d’entretien, le suivi des filtres et produits, et l’assistant pour le traitement de l’eau.</p>
    <p className="text-sm text-sanispa-steel">{paymentsPaused() ? "Ces services sont actuellement offerts, sans abonnement ni règlement." : "Retrouvez ces avantages avec l’abonnement SANISPA Premium."}</p>
    <Link href="/acces?next=compte" className="focus-ring inline-flex min-h-12 items-center border border-sanispa-line px-5 py-3 font-semibold">Découvrir mon espace spa et créer mon compte</Link>
  </section>;
}

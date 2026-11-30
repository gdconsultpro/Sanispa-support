"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { ButtonLink } from "./Button";
import { SpaActionCard } from "./SpaActionCard";
import { useClientSession } from "./SessionPrivacy";
import { localDeclarationChanged, readLocalProgress, type LocalDeclarationState } from "@/lib/storage";

export function DeclarationEntry({ home = false, cards = false }: { home?: boolean; cards?: boolean }) {
  const pathname = usePathname();
  const isAdmin = pathname === "/admin" || pathname.startsWith("/admin/");
  const email = useClientSession()?.user.email?.toLowerCase();
  const [hasDraft, setHasDraft] = useState(false);

  useEffect(() => {
    if (isAdmin) return;
    function update(draft: LocalDeclarationState) {
      setHasDraft(Boolean(draft && (!email || !draft.email || draft.email.trim().toLowerCase() === email)));
    }
    function read() {
      update(readLocalProgress()?.draft ?? null);
    }
    function onChange(event: Event) {
      update((event as CustomEvent<LocalDeclarationState>).detail);
    }
    read();
    window.addEventListener(localDeclarationChanged, onChange);
    window.addEventListener("storage", read);
    window.addEventListener("pageshow", read);
    return () => {
      window.removeEventListener(localDeclarationChanged, onChange);
      window.removeEventListener("storage", read);
      window.removeEventListener("pageshow", read);
    };
  }, [email, isAdmin, pathname]);

  if (isAdmin) return null;
  const label = hasDraft ? "Reprendre ma déclaration" : "Déclarer une panne";
  const href = hasDraft ? "/reprendre?local=1" : "/diagnostic";
  if (cards) return <div className="spa-action-list">
    <SpaActionCard href={href} title={label} description={hasDraft ? "Retrouver ma demande enregistrée sur cet appareil." : "Faire réparer mon spa et suivre mon intervention."} illustration="repair" />
    <SpaActionCard href="/installation" title="Installation & mise en service" description="Préparer les accès et l’arrivée de mon spa." illustration="installation" />
    {hasDraft ? <SpaActionCard href="/diagnostic?new=1" title="Nouvelle demande" description="Déclarer une autre panne." illustration="documents" /> : null}
  </div>;
  if (!home) return <Link href={href} className="focus-ring rounded-full bg-sanispa-blue px-4 py-3 text-white">{label}</Link>;
  return <>
    <ButtonLink href={href}>{label}</ButtonLink>
    <ButtonLink href="/installation" variant="secondary">Demander une installation</ButtonLink>
    {hasDraft ? <ButtonLink href="/diagnostic?new=1" variant="secondary">Nouvelle demande</ButtonLink> : null}
  </>;
}

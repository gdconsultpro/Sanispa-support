"use client";
import { useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { ButtonLink } from "@/components/Button";
import { loadPartnerSession, partnerToken, partnerAuthError } from "@/lib/partner-browser";
import { partnerPasswordPath } from "@/lib/partner-navigation";

export default function PartnerHomePage() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const token = await partnerToken("/partenaire");
      if (!token || cancelled) return;
      const session = await loadPartnerSession(token);
      if (!session || cancelled) return;
      if (session.passwordChangeRequired) { window.location.replace(partnerPasswordPath("/partenaire")); return; }
      if (session.partner.verification_status === "pending") { setPending(true); return; }
      window.location.replace(session.partner.role === "technician" ? "/terrain" : "/partenaire/planning");
    })().catch(cause => { if (!cancelled) setError(partnerAuthError(cause)); });
    return () => { cancelled = true; };
  }, []);
  return <AppShell compact>
    {error ? <section><h1 className="text-3xl font-bold">Votre espace partenaire</h1><p role="alert" className="mt-4 text-red-800">{error}</p><div className="mt-4"><ButtonLink href="/partenaire/connexion">Revenir à la connexion</ButtonLink></div></section>
      : pending ? <section><h1 className="text-3xl font-bold">Votre inscription</h1><p className="mt-4">Votre entreprise est en cours de vérification par SANISPA.</p><div className="mt-4"><ButtonLink href="/partenaire/compte">Consulter mon compte</ButtonLink></div></section>
      : <p role="status">Ouverture de votre espace…</p>}
  </AppShell>;
}

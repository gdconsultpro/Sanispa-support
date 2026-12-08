"use client";
import Image from "next/image";
import Link from "next/link";
import { paymentsPaused } from "@/lib/commercial-mode";
import { DeclarationEntry } from "./DeclarationEntry";
import { ClientAccountLink } from "./ClientAccountLink";
import { PartnerAppShell } from "./PartnerAppShell";
import { useProfessionalAccount } from "./ProfessionalAccountLink";
import { ProfessionalAccountLink } from "./ProfessionalAccountLink";
import { usePathname } from "next/navigation";
import { accountSpaces, requestedAccountSpace } from "@/lib/account-space";
import { ClientNavigation } from "./ClientNavigation";
import { ImmersiveMotionControl, useImmersiveMotion } from "./ImmersiveMotion";
import { AccountSignOut, useAccountIdentity } from "./AccountSpace";

export function AppShell({
  children,
  compact = false,
  clientSpace = false,
  clientHome = false,
  declarationFlow = false,
  clientNavigation,
}: {
  children: React.ReactNode;
  compact?: boolean;
  clientSpace?: boolean;
  clientHome?: boolean;
  declarationFlow?: boolean;
  clientNavigation?: React.ReactNode;
}) {
  const path = usePathname();
  const identity = useAccountIdentity();
  const professional = useProfessionalAccount();
  const space = requestedAccountSpace(path) ?? identity?.space;
  const current = space ? accountSpaces[space] : null;
  const immersive = space === "customer" || (!space && path === "/");
  const motion = useImmersiveMotion(immersive);
  const showClientNavigation = identity?.space === "customer" && !declarationFlow;
  if (space === "partner" && professional.status === "partner" && !professional.passwordChangeRequired && professional.role && !["/partenaire/connexion", "/partenaire/inscription", "/partenaire/mot-de-passe"].includes(path)) {
    return <PartnerAppShell role={professional.role} email={identity?.email} path={path}>{children}</PartnerAppShell>;
  }
  return (
    <main className={`app-background min-h-screen ${immersive ? "night-theme" : ""} ${showClientNavigation ? "night-with-navigation" : ""}`} data-motion={motion.enabled ? "on" : "off"} data-sanispa-interface={space ?? "public"}>
      {paymentsPaused() && space !== "admin" ? <div className="sanispa-service-banner px-4 py-2 text-center text-xs font-medium">{space === "partner" ? "Votre espace professionnel · Accès gratuit actuellement" : "Votre accompagnement spa · Services gratuits actuellement"}</div> : null}
      <header className="app-header">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 sm:py-4">
          <Link href={identity ? accountSpaces[identity.space].home : current?.login ?? "/"} className="app-header__brand inline-flex items-center focus-ring">
            <Image
              src="/sanispa-logo.png"
              width={120}
              height={72}
              priority
              alt="SANISPA"
              className="h-12 w-auto object-contain"
            />
          </Link>
          <nav aria-label={current?.label ?? "Choisir mon espace"} className="flex min-w-0 max-w-full flex-wrap items-center gap-2 text-sm font-bold sm:justify-end">
            {space === "admin" ? <Link href="/admin" className="focus-ring rounded-full border bg-white px-4 py-3">Administration</Link>
              : space === "partner" ? <><ProfessionalAccountLink clientSpace={false} />{identity?.space === "partner" ? <><Link href="/partenaire/planning" className="focus-ring rounded-full border bg-white px-4 py-3">Mon planning</Link><Link href="/partenaire/interventions" className="focus-ring rounded-full border bg-white px-4 py-3">Mes interventions</Link></> : null}</>
              : <>{clientHome || declarationFlow || (immersive && (identity?.space === "customer" || path === "/")) ? null : <DeclarationEntry />}{identity?.space === "customer" && !declarationFlow ? null : <ClientAccountLink clientSpace={clientSpace} />}{!space && !declarationFlow && !immersive ? <ProfessionalAccountLink clientSpace={false} /> : null}</>}
            {immersive ? <ImmersiveMotionControl {...motion} /> : null}
            {identity && !immersive ? <AccountSignOut destination={accountSpaces[identity.space].login} /> : null}
          </nav>
        </div>
        {current && !immersive ? <div className="mx-auto flex max-w-7xl flex-wrap justify-between gap-2 px-4 pb-3 text-sm text-[#e2eef5] sm:px-6"><span className="font-bold">{current.label}</span>{identity ? <span className="break-all">{identity.email}</span> : null}</div> : null}
      </header>
      <div
        className={`app-content mx-auto w-full min-w-0 max-w-7xl px-4 sm:px-6 ${compact ? "py-6" : "py-8 sm:py-12"}`}
      >
        {children}
      </div>
      {showClientNavigation ? clientNavigation ?? <ClientNavigation /> : null}
      {!showClientNavigation ? <footer className="mx-auto flex max-w-7xl flex-wrap justify-between gap-4 border-t border-sanispa-line px-4 py-7 text-sm text-sanispa-steel"><span>SANISPA Support · {current?.label ?? "Votre spa, bien accompagné"}</span><div className="flex flex-wrap gap-5">{space === "admin" ? null : space === "partner" ? <Link href="/partenaire/inscription" className="focus-ring rounded underline">Mon inscription professionnelle</Link> : space === "customer" ? <Link href={identity?.space === "customer" ? "/espace-client?view=coordonnees" : "/connexion?next=compte"} className="focus-ring rounded underline">Mon compte particulier</Link> : <><Link href="/connexion" className="focus-ring rounded underline">Particuliers</Link><Link href="/partenaire/connexion" className="focus-ring rounded underline">Professionnels</Link></>}</div></footer> : null}
    </main>
  );
}

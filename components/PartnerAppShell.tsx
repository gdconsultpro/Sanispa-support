"use client";
import Image from "next/image";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { CalendarDays, ClipboardList, Users, Package, MapPin, Inbox, UserRound, Menu, X, Sun } from "lucide-react";
import { AccountSignOut } from "./AccountSpace";
import { partnerAdminMenu, partnerFieldMenu, partnerOfficeSections, partnerInterface, partnerScreenRedirect } from "@/lib/partner-interface";

const icons = { calendar: CalendarDays, jobs: ClipboardList, clients: Users, parts: Package, map: MapPin, inbox: Inbox, account: UserRound, today: Sun };
export function PartnerAppShell({ children, role, email, path }: { children: ReactNode; role: string; email?: string; path: string }) {
  const field = partnerInterface(role, path) === "field";
  const dialog = useRef<HTMLDialogElement>(null);
  const [search, setSearch] = useState("");
  const [allowed, setAllowed] = useState(() => partnerScreenRedirect(role, path) === null);
  useEffect(() => {
    const query = window.location.search;
    setSearch(query);
    const redirect = partnerScreenRedirect(role, path, query, window.location.hash);
    setAllowed(redirect === null);
    if (redirect) window.location.replace(redirect);
  }, [path, role]);
  const items = field ? partnerFieldMenu : partnerAdminMenu;
  const officeCases = !field && ["/partenaire/interventions", "/partenaire/suivi", "/partenaire/leads"].some(prefix=>path===prefix||path.startsWith(prefix+"/"));
  const current = officeCases ? partnerAdminMenu[1] : items.find(item => {
    const [page, query] = item.href.split("?");
    return page === path && (query ? new URLSearchParams(search).get("view") === new URLSearchParams(query).get("view") : new URLSearchParams(search).get("view") !== "clients");
  });
  function navigation(mobile = false) {
    return <nav aria-label={field ? "Navigation technicien terrain" : "Navigation partenaire administrateur"} className="partner-app-menu">
      {items.map(item => { const Icon=icons[item.icon]; return <a key={item.href} href={item.href} aria-current={current?.href === item.href ? "page" : undefined} onClick={() => { if(mobile) dialog.current?.close(); }}><Icon size={20} aria-hidden="true" /><span>{item.label}</span></a>; })}
      {role === "owner" ? <a href={field ? "/partenaire/planning" : "/terrain"}>{field ? <CalendarDays size={20} aria-hidden="true"/> : <Sun size={20} aria-hidden="true"/>}<span>{field ? "Retour à la gestion" : "Ouvrir l’application terrain"}</span></a> : null}
    </nav>;
  }
  return <main className={`partner-app ${field ? "partner-app--field" : "partner-app--admin"}`} data-sanispa-interface={field ? "technician" : "partner-admin"}>
    <a className="sr-only focus:not-sr-only" href="#partner-content">Aller au contenu</a>
    <header className="partner-app-topbar">
      <button type="button" className="partner-app-menu-button" aria-label="Ouvrir le menu" onClick={() => dialog.current?.showModal()}><Menu size={25} aria-hidden="true" /></button>
      <a href={field ? "/terrain" : "/partenaire/planning"} className="partner-app-brand"><Image src="/sanispa-logo.png" alt="SANISPA" width={78} height={48} priority /><span>{field ? "Terrain" : "Partenaire administrateur"}</span></a>
      <span className="partner-app-topbar-label">{current?.label ?? (field ? "Fiche d’intervention" : "Gestion de l’entreprise")}</span>
      <a href={field ? "/terrain/compte" : "/partenaire/compte"} className="partner-app-account" aria-label="Mon compte"><UserRound size={22} aria-hidden="true" /></a>
    </header>
    <div className="partner-app-layout">
      <aside className="partner-app-sidebar"><p className="partner-app-section-label">{field ? "Mes interventions terrain" : "Gestion de l’entreprise"}</p>{navigation()}<div className="partner-app-sidebar-account">{!field ? <a href="/partenaire/compte" className="partner-settings-link">Mon compte et mon équipe</a> : null}<p>{email}</p><AccountSignOut destination="/partenaire/connexion" /></div></aside>
      <div id="partner-content" className="partner-app-content">{allowed ? <>{officeCases ? <nav className="office-section-tabs" aria-label="Rubriques des interventions">{partnerOfficeSections.map(item=><a key={item.href} href={item.href} aria-current={path===item.href||path.startsWith(item.href+"/")?"page":undefined}>{item.label}</a>)}</nav> : null}{children}</> : <p role="status">Ouverture de votre espace terrain…</p>}</div>
    </div>
    <dialog ref={dialog} className="partner-app-dialog" aria-labelledby="partner-menu-title" onClick={event => { if(event.target===event.currentTarget)dialog.current?.close(); }}>
      <div className="partner-app-dialog-heading"><h2 id="partner-menu-title">{field ? "Espace technicien terrain" : "Partenaire administrateur"}</h2><button type="button" aria-label="Fermer le menu" onClick={() => dialog.current?.close()}><X size={25} aria-hidden="true" /></button></div>
      {navigation(true)}<div className="partner-app-sidebar-account">{!field ? <a href="/partenaire/compte" className="partner-settings-link">Mon compte et mon équipe</a> : null}<p>{email}</p><AccountSignOut destination="/partenaire/connexion" /></div>
    </dialog>
    {field ? <nav className="partner-app-bottom" aria-label="Accès rapides terrain">{partnerFieldMenu.map(item => {const Icon=icons[item.icon];return <a key={item.href} href={item.href} aria-current={current?.href===item.href?"page":undefined}><Icon size={22} aria-hidden="true" /><span>{item.label}</span></a>;})}</nav> : null}
  </main>;
}

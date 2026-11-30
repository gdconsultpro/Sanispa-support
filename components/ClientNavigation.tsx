"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ClipboardList, Droplets, UserRound, Waves } from "lucide-react";
import { clientPrimaryView, clientPrimaryViews, clientViewPath, type ClientPrimaryView, type ClientView } from "@/lib/client-navigation";
const icons = [Waves, ClipboardList, Droplets, UserRound];
export function ClientNavigation({ view, onSelect }: { view?: ClientView; onSelect?: (view: ClientPrimaryView) => void }) {
  const path = usePathname();
  const active = clientPrimaryView(view ?? (path.startsWith("/premium") ? "entretien" : path.startsWith("/espace-client/interventions") || path === "/visio" ? "demandes" : "accueil"));
  const index = clientPrimaryViews.findIndex(([key]) => key === active);
  return <nav aria-label="Rubriques de mon espace spa" className="night-client-nav" style={{ "--nav-index": index } as React.CSSProperties}>
    {clientPrimaryViews.map(([key, label], i) => {
      const Icon = icons[i];
      const content = <><Icon size={21} aria-hidden="true" /><span>{label}</span></>;
      const props = { className: "focus-ring", "aria-current": active === key ? "page" as const : undefined };
      return onSelect ? <button key={key} type="button" {...props} onClick={() => onSelect(key)}>{content}</button>
        : <Link key={key} href={clientViewPath(key)} {...props}>{content}</Link>;
    })}
  </nav>;
}

"use client";

import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useState } from "react";
import { serviceCategories, type ServiceCategory } from "@/lib/service-category";

const preferenceKey = "sanispa-service-category";
const ServiceSelection = createContext<{ category: ServiceCategory; choose: (category: ServiceCategory) => void }>({ category: "sav", choose: () => {} });
export const useServiceCategory = () => useContext(ServiceSelection).category;

export function ServiceCategoryProvider({ children }: { children: React.ReactNode }) {
  const [category, setCategory] = useState<ServiceCategory>("sav");
  const pathname = usePathname();
  useEffect(() => {
    const read = () => {
      let saved: string | null = null;
      try { saved = window.sessionStorage.getItem(preferenceKey); } catch { /* Optional preference. */ }
      const value = new URLSearchParams(window.location.search).get("categorie") ?? saved;
      setCategory(value === "installation" ? "installation" : "sav");
    };
    read();
    window.addEventListener("popstate", read);
    return () => window.removeEventListener("popstate", read);
  }, [pathname]);

  function choose(value: ServiceCategory) {
    setCategory(value);
    try { window.sessionStorage.setItem(preferenceKey, value); } catch { /* The selector still works without storage. */ }
    const url = new URL(window.location.href);
    url.searchParams.set("categorie", value);
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
  }
  return <ServiceSelection.Provider value={{ category, choose }}>{children}</ServiceSelection.Provider>;
}

export function ServiceCategories() {
  const { category, choose } = useContext(ServiceSelection);
  return <div className="my-5 grid gap-2 sm:grid-cols-2" role="group" aria-label="Catégorie d’intervention">
    {serviceCategories.map(item => <button key={item.value} type="button" aria-pressed={category === item.value} onClick={() => choose(item.value)}
      className={`focus-ring min-h-14 rounded-xl border px-5 py-3 text-left font-bold ${category === item.value ? "border-sanispa-blue bg-sanispa-blue text-white" : "border-sanispa-line bg-white text-sanispa-navy"}`}>
      {item.label}
    </button>)}
  </div>;
}

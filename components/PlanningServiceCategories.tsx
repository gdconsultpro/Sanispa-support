"use client";

import { planningServiceCategories, type PlanningServiceCategory } from "@/lib/service-category";

export function PlanningServiceCategories({ category, onChange }: {
  category: PlanningServiceCategory; onChange: (value: PlanningServiceCategory) => void;
}) {
  return <div className="my-5 grid gap-2 sm:grid-cols-3" role="group" aria-label="Interventions affichées dans le planning">
    {planningServiceCategories.map(item => <button key={item.value} type="button" aria-pressed={category === item.value} onClick={() => onChange(item.value)}
      className={`focus-ring min-h-14 rounded-xl border px-5 py-3 text-left font-bold ${category === item.value ? "border-sanispa-blue bg-sanispa-blue text-white" : "border-sanispa-line bg-white text-sanispa-navy"}`}>
      {item.label}
    </button>)}
  </div>;
}

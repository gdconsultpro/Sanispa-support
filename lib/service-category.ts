export type ServiceCategory = "sav" | "installation";
export function serviceCategory(problemType?: string | null): ServiceCategory {
  return problemType === "installation" ? "installation" : "sav";
}
export const serviceCategories = [
  { value: "sav", label: "Intervention SAV" },
  { value: "installation", label: "Installation & mise en service" },
] as const;

export type PlanningServiceCategory = ServiceCategory | "all";
export const planningServiceCategories = [
  { value: "all", label: "Toutes les interventions" },
  ...serviceCategories,
] as const;
export function matchesPlanningService(problemType: string | null | undefined, category: PlanningServiceCategory = "all") {
  return category === "all" || serviceCategory(problemType) === category;
}

export type ServiceCategory = "sav" | "installation";
export function serviceCategory(problemType?: string | null): ServiceCategory {
  return problemType === "installation" ? "installation" : "sav";
}
export const serviceCategories = [
  { value: "sav", label: "Intervention SAV" },
  { value: "installation", label: "Installation & mise en service" },
] as const;

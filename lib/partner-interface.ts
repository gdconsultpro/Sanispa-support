export type PartnerInterface = "admin" | "field";
export const partnerAdminMenu = [
  { label: "Planning", href: "/partenaire/planning", icon: "calendar" },
  { label: "Interventions", href: "/partenaire/interventions", icon: "jobs" },
  { label: "Clients", href: "/partenaire/planning?view=clients", icon: "clients" },
] as const;
export const partnerOfficeSections = [
  { label: "Dossiers", href: "/partenaire/interventions" },
  { label: "Pièces et relances", href: "/partenaire/suivi" },
  { label: "Nouvelles demandes", href: "/partenaire/leads" },
] as const;
export const partnerFieldMenu = [
  { label: "Aujourd’hui", href: "/terrain", icon: "today" },
  { label: "Mon planning", href: "/terrain/planning", icon: "calendar" },
  { label: "À planifier", href: "/terrain/a-planifier", icon: "inbox" },
  { label: "Mon compte", href: "/terrain/compte", icon: "account" },
] as const;
export function partnerInterface(role: string, path = ""): PartnerInterface {
  return role === "technician" || path === "/terrain" || path.startsWith("/terrain/") ? "field" : "admin";
}
export function partnerScreenRedirect(role: string, path: string, search = "", hash = "") {
  if (role !== "technician") return null;
  if (!isTechnicianScreen(path, search)) return "/terrain";
  return path === "/terrain" || path.startsWith("/terrain/") ? null : toFieldPath(path + search + hash);
}
export function isTechnicianScreen(path: string, search = "") {
  if (["/terrain/a-planifier", "/terrain/interventions/nouvelle"].includes(path)) return true;
  path = toOfficePath(path);
  const query = new URLSearchParams(search);
  if (path === "/partenaire/planning") return !["view", "modifier", "nouvelle"].some(key => query.has(key));
  return ["/partenaire/ma-journee", "/partenaire/interventions", "/partenaire/compte", "/partenaire/mot-de-passe", "/partenaire/visio"].includes(path)
    || /^\/partenaire\/interventions\/(?:privees\/)?[a-f0-9-]{36}$/i.test(path);
}

export function toFieldPath(path: string) {
  return path.replace(/^\/partenaire\/ma-journee(?=[?#]|$)/, "/terrain")
    .replace(/^\/partenaire(?=\/(?:planning|interventions|compte|visio)(?:[/?#]|$))/, "/terrain");
}
export function toOfficePath(path: string) {
  return path.replace(/^\/terrain(?=[?#]|$)/, "/partenaire/ma-journee")
    .replace(/^\/terrain(?=\/)/, "/partenaire");
}

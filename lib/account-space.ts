export type AccountSpace = "customer" | "partner" | "admin";

export function isAccountSpace(value: unknown): value is AccountSpace {
  return value === "customer" || value === "partner" || value === "admin";
}

export const accountSpaces = {
  customer: { label: "Espace particulier", home: "/espace-client", login: "/connexion" },
  partner: { label: "Espace professionnel", home: "/partenaire", login: "/partenaire/connexion" },
  admin: { label: "Administration SANISPA", home: "/admin", login: "/admin/connexion" },
} as const;

export function requestedAccountSpace(path: string): AccountSpace | null {
  if (path === "/admin" || path.startsWith("/admin/")) return "admin";
  if (path === "/terrain" || path.startsWith("/terrain/")) return "partner";
  if (path === "/partenaire" || path.startsWith("/partenaire/")) return "partner";
  if (["/connexion", "/acces", "/inscription", "/installation", "/espace-client", "/diagnostic", "/questionnaire", "/upload", "/resume", "/confirmation", "/demande-envoyee", "/premium", "/visio"].some(base => path === base || path.startsWith(base + "/"))) return "customer";
  return null;
}

export function mayOpenAccountSpace(space: AccountSpace, path: string) {
  // A new professional confirms their identity before registering their company.
  if (space === "customer" && path === "/partenaire/inscription") return true;
  const requested = requestedAccountSpace(path);
  return !requested || requested === space;
}
